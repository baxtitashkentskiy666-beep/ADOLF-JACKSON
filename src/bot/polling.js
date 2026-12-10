const { processTelegramUpdate } = require('./updateProcessor');

const BOT_COMMANDS = [
  { command: 'start', description: 'Запуск и проверка работы бота' },
  { command: 'help', description: 'Список всех доступных команд' },
  { command: 'stats', description: 'Общая статистика продаж' },
  { command: 'today', description: 'Продажи за сегодня' },
  { command: 'month', description: 'Продажи за текущий месяц' },
  { command: 'orders', description: 'Последние заказы' },
  { command: 'categories', description: 'Категории и подкатегории' },
  { command: 'customers', description: 'Список клиентов' },
  { command: 'top', description: 'Самые продаваемые товары' }
];

/**
 * Long Polling клиент для работы бота без публичного HTTPS Webhook (локальный запуск).
 */
class TelegramPoller {
  /**
   * @param {object} deps
   * @param {import('better-sqlite3').Database} deps.db
   * @param {import('./telegramClient')} deps.telegramClient
   * @param {import('./commands')} deps.commandHandler
   */
  constructor({ db, telegramClient, commandHandler }) {
    this.db = db;
    this.telegramClient = telegramClient;
    this.commandHandler = commandHandler;
    this.running = false;
    this.offset = null;
    this.retryTimer = null;
    this.loopPromise = null;
  }

  async start() {
    if (this.running || !this.telegramClient.isConfigured()) {
      return false;
    }

    this.running = true;
    try {
      const me = await this.telegramClient.getMe();
      await this.telegramClient.deleteWebhook(false);
      await this.telegramClient.setMyCommands(BOT_COMMANDS).catch(() => {});
      console.log(`🤖 Telegram бот @${me.username} (${me.first_name}) подключён (Long Polling)`);
    } catch (err) {
      console.error('❌ Ошибка инициализации Telegram Long Polling:', err.message);
    }

    this.loopPromise = this.pollLoop();
    return true;
  }

  async pollLoop() {
    while (this.running) {
      try {
        const updates = await this.telegramClient.getUpdates(this.offset, 20);
        if (Array.isArray(updates)) {
          for (const update of updates) {
            if (typeof update?.update_id === 'number') {
              this.offset = update.update_id + 1;
            }
            try {
              await processTelegramUpdate({
                db: this.db,
                commandHandler: this.commandHandler,
                update
              });
            } catch (err) {
              console.error('[TelegramPoller] Ошибка обработки обновления:', err.message);
            }
          }
        }
      } catch (err) {
        if (!this.running) break;
        console.error('[TelegramPoller] Ошибка getUpdates:', err.message);
        await this.sleep(3000);
      }
    }
  }

  sleep(ms) {
    return new Promise((resolve) => {
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        resolve();
      }, ms);
    });
  }

  stop() {
    this.running = false;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }
}

module.exports = {
  BOT_COMMANDS,
  TelegramPoller
};
