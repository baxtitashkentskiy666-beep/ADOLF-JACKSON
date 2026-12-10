/**
 * Минималистичный HTTP-клиент для Telegram Bot API (строго без Long Polling).
 */
class TelegramClient {
  /**
   * @param {object} [options]
   * @param {string} [options.token]
   * @param {string} [options.apiBaseUrl]
   * @param {typeof fetch} [options.fetchImpl]
   */
  constructor(options = {}) {
    this.token = options.token !== undefined ? options.token : (process.env.TELEGRAM_BOT_TOKEN || '');
    this.apiBaseUrl = (options.apiBaseUrl || 'https://api.telegram.org').replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
  }

  isConfigured() {
    return Boolean(this.token && this.token !== 'your_telegram_bot_token_here');
  }

  /**
   * Выполняет POST-запрос к Telegram Bot API без утечки токена в сообщениях об ошибках.
   * @param {string} method
   * @param {object} [payload]
   * @param {object} [options]
   * @param {number} [options.timeoutMs]
   */
  async call(method, payload = {}, options = {}) {
    if (!this.isConfigured()) {
      throw new Error('TELEGRAM_BOT_TOKEN не настроен в .env');
    }

    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 10000;
    const url = `${this.apiBaseUrl}/bot${this.token}/${method}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await this.fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      const data = await response.json().catch(() => null);
      if (!response.ok || !data || data.ok !== true) {
        const desc = (data && data.description) ? data.description : `HTTP ${response.status}`;
        throw new Error(`Telegram API (${method}): ${desc}`);
      }
      return data.result;
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new Error(`Telegram API (${method}): превышен таймаут ожидания (${Math.round(timeoutMs / 1000)} сек)`);
      }
      // Гарантируем, что токен никогда не попадёт в текст ошибки
      const safeMessage = String(err.message || err).replace(this.token, '[REDACTED]');
      throw new Error(safeMessage);
    } finally {
      clearTimeout(timer);
    }
  }

  async sendMessage(chatId, text, options = {}) {
    return this.call('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: options.parseMode || 'HTML',
      disable_web_page_preview: true,
      ...options.extra
    });
  }

  async setWebhook(url, secretToken) {
    const payload = {
      url,
      allowed_updates: ['message', 'edited_message']
    };
    if (secretToken) {
      payload.secret_token = secretToken;
    }
    return this.call('setWebhook', payload);
  }

  async getWebhookInfo() {
    return this.call('getWebhookInfo', {});
  }

  async deleteWebhook(dropPendingUpdates = false) {
    return this.call('deleteWebhook', { drop_pending_updates: dropPendingUpdates });
  }

  async getUpdates(offset, timeout = 20) {
    const payload = {
      timeout,
      allowed_updates: ['message', 'edited_message']
    };
    if (offset !== undefined && offset !== null) {
      payload.offset = offset;
    }
    return this.call('getUpdates', payload, { timeoutMs: (timeout + 10) * 1000 });
  }

  async setMyCommands(commands) {
    return this.call('setMyCommands', { commands });
  }

  async getMe() {
    return this.call('getMe', {});
  }
}

module.exports = TelegramClient;
