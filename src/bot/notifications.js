const { formatUZS, escapeHtml, formatPaymentStatusLabel } = require('../utils/formatters');

/**
 * Возвращает список ID авторизованных владельцев магазина.
 * @returns {string[]}
 */
function getAuthorizedOwnerIds() {
  const ids = [];
  const primary = String(process.env.TELEGRAM_OWNER_ID || '').trim();
  if (primary) ids.push(primary);

  const extra = String(process.env.TELEGRAM_EXTRA_OWNER_IDS || '').trim();
  if (extra) {
    for (const part of extra.split(',')) {
      const clean = part.trim();
      if (clean && !ids.includes(clean)) {
        ids.push(clean);
      }
    }
  }
  return ids;
}

/**
 * Форматирует сообщение о новой покупке для Telegram.
 * @param {object} order
 * @returns {string}
 */
function formatOrderNotificationMessage(order) {
  const statusInfo = formatPaymentStatusLabel(order.paymentStatus);

  const lines = [
    '🛍 <b>НОВАЯ ПОКУПКА!</b>',
    '',
    `👤 <b>Клиент:</b> ${escapeHtml(order.customer.name)}`,
    `🆔 <b>ID:</b> <code>${escapeHtml(order.customer.id)}</code>`,
    `📦 <b>Заказ:</b> #${escapeHtml(order.orderNumber)}`,
    '',
    '<b>Товары:</b>'
  ];

  order.items.forEach((item, idx) => {
    lines.push(`${idx + 1}. <b>${escapeHtml(item.name)}</b>`);
    lines.push(`Категория: ${escapeHtml(item.category)}`);
    lines.push(`Подкатегория: ${escapeHtml(item.subcategory || 'Общая')}`);
    lines.push(`Цена: ${formatUZS(item.unitPrice)}`);
    lines.push(`Количество: ${item.quantity}`);
    if (idx < order.items.length - 1) {
      lines.push('');
    }
  });

  lines.push('');
  lines.push(`💰 <b>Итого:</b> ${formatUZS(order.totalAmount)}`);
  lines.push('');
  lines.push(`💳 <b>Оплата:</b> ${escapeHtml(order.paymentMethod)}`);
  lines.push(`${statusInfo.emoji} <b>Статус:</b> ${escapeHtml(statusInfo.label)}`);
  lines.push('');
  lines.push(`📅 <b>Дата:</b> ${escapeHtml(order.purchaseDateDisplay)}`);
  lines.push(`🕒 <b>Время:</b> ${escapeHtml(order.purchaseTimeDisplay)}`);

  return lines.join('\n');
}

/**
 * Сервис отправки уведомлений владельцу о новых покупках.
 */
class NotificationService {
  /**
   * @param {object} deps
   * @param {import('./telegramClient')} deps.telegramClient
   * @param {import('../services/orderService')} deps.orderService
   * @param {import('better-sqlite3').Database} deps.db
   */
  constructor({ telegramClient, orderService, db }) {
    this.telegramClient = telegramClient;
    this.orderService = orderService;
    this.db = db;
  }

  isNotificationsEnabled() {
    const row = this.db.prepare("SELECT value FROM settings WHERE key = 'notifications_enabled'").get();
    return !row || row.value !== 'false';
  }

  /**
   * Отправляет уведомление о сохранённом заказе (с защитой от повторной отправки).
   * @param {object} order
   */
  async notifyNewOrder(order) {
    if (!order) {
      return { sent: false, skipped: true, reason: 'Заказ не найден' };
    }

    // Защита от повторного уведомления по одному и тому же заказу
    if (order.telegramNotified) {
      return { sent: true, skipped: true, messageId: order.telegramMessageId, reason: 'Уведомление уже отправлено ранее' };
    }

    if (!this.isNotificationsEnabled()) {
      this.orderService.markNotificationResult(order.id, {
        sent: false,
        status: 'skipped',
        error: 'Уведомления отключены в настройках'
      });
      return { sent: false, skipped: true, reason: 'Уведомления отключены в настройках' };
    }

    const ownerIds = getAuthorizedOwnerIds();
    if (ownerIds.length === 0 || !this.telegramClient.isConfigured()) {
      const reason = !this.telegramClient.isConfigured()
        ? 'TELEGRAM_BOT_TOKEN не задан'
        : 'TELEGRAM_OWNER_ID не задан';
      this.orderService.markNotificationResult(order.id, {
        sent: false,
        status: 'failed',
        error: reason
      });
      return { sent: false, skipped: false, error: reason };
    }

    const text = formatOrderNotificationMessage(order);
    let primaryMessageId = null;
    const errors = [];

    for (const ownerId of ownerIds) {
      try {
        const res = await this.telegramClient.sendMessage(ownerId, text);
        if (!primaryMessageId && res && res.message_id) {
          primaryMessageId = res.message_id;
        }
      } catch (err) {
        errors.push(`owner(${ownerId}): ${err.message}`);
      }
    }

    if (primaryMessageId || errors.length < ownerIds.length) {
      this.orderService.markNotificationResult(order.id, {
        sent: true,
        messageId: primaryMessageId,
        error: errors.length > 0 ? errors.join('; ') : null,
        status: 'sent'
      });
      return { sent: true, messageId: primaryMessageId, partialErrors: errors };
    }

    const errMsg = errors.join('; ') || 'Неизвестная ошибка Telegram API';
    this.orderService.markNotificationResult(order.id, {
      sent: false,
      status: 'failed',
      error: errMsg
    });
    return { sent: false, error: errMsg };
  }
}

module.exports = {
  getAuthorizedOwnerIds,
  formatOrderNotificationMessage,
  NotificationService
};
