const { formatUZS, escapeHtml, formatPaymentStatusLabel } = require('../utils/formatters');
const { getAuthorizedOwnerIds } = require('./notifications');

/**
 * Обработчик команд Telegram-бота (только для авторизованного владельца магазина).
 */
class BotCommandHandler {
  /**
   * @param {object} deps
   * @param {import('./telegramClient')} deps.telegramClient
   * @param {import('../services/orderService')} deps.orderService
   * @param {import('../services/categoryService')} deps.categoryService
   */
  constructor({ telegramClient, orderService, categoryService }) {
    this.telegramClient = telegramClient;
    this.orderService = orderService;
    this.categoryService = categoryService;
  }

  /**
   * Проверяет, принадлежит ли сообщение авторизованному владельцу магазина.
   * @param {object} message
   */
  isAuthorizedOwner(message) {
    const ownerIds = getAuthorizedOwnerIds();
    const fromId = message?.from?.id !== undefined ? String(message.from.id) : '';
    const chatId = message?.chat?.id !== undefined ? String(message.chat.id) : '';
    if (ownerIds.length === 0) return false;
    return ownerIds.includes(fromId) || (message?.chat?.type === 'private' && ownerIds.includes(chatId));
  }

  /**
   * Разбирает обновление Telegram и формирует ответ.
   * @param {object} update
   * @returns {Promise<{ handled: boolean, authorized: boolean, command?: string, replyText?: string }>}
   */
  async handleUpdate(update) {
    const message = update?.message || update?.edited_message;
    if (!message || !message.chat || typeof message.text !== 'string') {
      return { handled: false, authorized: true };
    }

    const chatId = String(message.chat.id);
    const fromId = message?.from?.id !== undefined ? String(message.from.id) : chatId;
    const rawText = message.text.trim();

    if (getAuthorizedOwnerIds().length === 0) {
      console.log(`[Telegram Bot] Получено сообщение от ID=${fromId}, но TELEGRAM_OWNER_ID ещё не задан в .env.`);
      await this.safeReply(
        chatId,
        `⚠️ <b>Владелец бота ещё не настроен.</b>\n\nВаш Telegram ID: <code>${escapeHtml(fromId)}</code>\nДобавьте <code>TELEGRAM_OWNER_ID=${escapeHtml(fromId)}</code> в файл <code>.env</code> и перезапустите сервер, чтобы активировать команды и уведомления о продажах.`
      );
      return { handled: true, authorized: false, command: 'owner_not_configured' };
    }

    if (!rawText.startsWith('/')) {
      if (!this.isAuthorizedOwner(message)) {
        await this.safeReply(chatId, '⛔ Доступ запрещён. Этот бот предназначен только для владельца магазина.');
        return { handled: true, authorized: false };
      }
      await this.safeReply(
        chatId,
        'ℹ️ Используйте команды бота. Отправьте /help, чтобы увидеть список всех доступных команд.'
      );
      return { handled: true, authorized: true, command: 'text' };
    }

    if (!this.isAuthorizedOwner(message)) {
      await this.safeReply(
        chatId,
        '⛔ <b>Доступ запрещён.</b>\nЭтот бот отправляет уведомления о продажах только авторизованному владельцу магазина.'
      );
      return { handled: true, authorized: false, command: 'unauthorized' };
    }

    const parts = rawText.split(/\s+/);
    const command = parts[0].split('@')[0].toLowerCase();
    const arg = parts.slice(1).join(' ').trim();

    let replyText = '';
    switch (command) {
      case '/start':
        replyText = this.buildStartMessage(message);
        break;
      case '/help':
        replyText = this.buildHelpMessage();
        break;
      case '/stats':
        replyText = this.buildStatsMessage();
        break;
      case '/today':
        replyText = this.buildTodayMessage();
        break;
      case '/month':
        replyText = this.buildMonthMessage();
        break;
      case '/orders':
        replyText = this.buildOrdersMessage();
        break;
      case '/categories':
        replyText = this.buildCategoriesMessage();
        break;
      case '/customers':
        replyText = this.buildCustomersMessage();
        break;
      case '/customer':
        replyText = this.buildCustomerDetailMessage(arg);
        break;
      case '/top':
        replyText = this.buildTopProductsMessage();
        break;
      default:
        replyText = `❓ Неизвестная команда: <code>${escapeHtml(command)}</code>\n\nОтправьте /help для списка команд.`;
        break;
    }

    await this.safeReply(chatId, replyText);
    return { handled: true, authorized: true, command, replyText };
  }

  async safeReply(chatId, text) {
    if (!this.telegramClient.isConfigured()) return null;
    try {
      return await this.telegramClient.sendMessage(chatId, text);
    } catch (err) {
      console.error('[BotCommandHandler] Ошибка отправки ответа:', err.message);
      return null;
    }
  }

  buildStartMessage(message) {
    const firstName = message?.from?.first_name ? escapeHtml(message.from.first_name) : 'Владелец';
    return [
      `👋 <b>Добро пожаловать, ${firstName}!</b>`,
      '',
      '🤖 Бот уведомлений о продажах магазина активен и готов к работе.',
      'Вы будете мгновенно получать уведомление о каждом новом заказе с деталями товаров, категорий, оплаты и клиента.',
      '',
      '📌 Быстрые команды:',
      '/stats — общая статистика продаж',
      '/today — продажи за сегодня',
      '/month — продажи за месяц',
      '/orders — последние заказы',
      '/top — популярные товары',
      '/help — полный список команд'
    ].join('\n');
  }

  buildHelpMessage() {
    return [
      '📖 <b>Справка по командам бота</b>',
      '',
      '/start — запуск и проверка работы бота',
      '/help — список всех доступных команд',
      '/stats — общая статистика продаж (выручка, заказы, категории)',
      '/today — продажи за сегодня',
      '/month — продажи за текущий месяц',
      '/orders — история последних заказов',
      '/categories — список всех категорий и подкатегорий',
      '/customers — список клиентов магазина',
      '/customer <code>ID</code> — история покупок конкретного клиента (пример: <code>/customer 123456789</code>)',
      '/top — самые продаваемые товары'
    ].join('\n');
  }

  buildStatsMessage() {
    const stats = this.orderService.getStats();
    const o = stats.overview;
    const lines = [
      '📊 <b>ОБЩАЯ СТАТИСТИКА ПРОДАЖ</b>',
      '',
      `💰 Общая выручка: <b>${formatUZS(o.totalRevenue)}</b>`,
      `✅ Оплачено: ${formatUZS(o.paidRevenue)}`,
      `📦 Всего заказов: <b>${o.totalOrders}</b>`,
      `🛍 Продано товаров: <b>${o.totalItemsSold} шт.</b>`,
      `👥 Клиентов: <b>${o.totalCustomers}</b>`,
      `🧾 Средний чек: <b>${formatUZS(o.averageOrderValue)}</b>`,
      '',
      `📅 Сегодня: ${stats.periods.today.ordersCount} зак. — <b>${formatUZS(stats.periods.today.revenue)}</b>`,
      `📆 Неделя (7 дн.): ${stats.periods.week.ordersCount} зак. — <b>${formatUZS(stats.periods.week.revenue)}</b>`,
      `🗓 Месяц: ${stats.periods.month.ordersCount} зак. — <b>${formatUZS(stats.periods.month.revenue)}</b>`
    ];

    if (stats.popularCategories.length > 0) {
      lines.push('', '🏷 <b>Топ категорий:</b>');
      stats.popularCategories.slice(0, 5).forEach((cat, idx) => {
        lines.push(`${idx + 1}. ${escapeHtml(cat.categoryName)} — ${formatUZS(cat.revenue)} (${cat.itemsSold} шт.)`);
      });
    }

    return lines.join('\n');
  }

  buildTodayMessage() {
    const stats = this.orderService.getStats();
    const today = stats.periods.today;
    const { orders } = this.orderService.listOrders({
      dateFrom: stats.todayDate,
      dateTo: stats.todayDate,
      limit: 10
    });

    const lines = [
      `📅 <b>ПРОДАЖИ ЗА СЕГОДНЯ (${stats.todayDate})</b>`,
      '',
      `📦 Заказов: <b>${today.ordersCount}</b>`,
      `🛍 Товаров продано: <b>${today.itemsSold} шт.</b>`,
      `💰 Выручка: <b>${formatUZS(today.revenue)}</b>`
    ];

    if (orders.length === 0) {
      lines.push('', 'За сегодня заказов пока не поступало.');
    } else {
      lines.push('', '<b>Последние заказы сегодня:</b>');
      orders.forEach((ord) => {
        const st = formatPaymentStatusLabel(ord.paymentStatus);
        lines.push(
          `• #${escapeHtml(ord.orderNumber)} — ${escapeHtml(ord.customer.name)} — <b>${formatUZS(ord.totalAmount)}</b> (${st.emoji} ${escapeHtml(st.label)}, ${ord.purchaseTimeDisplay})`
        );
      });
    }

    return lines.join('\n');
  }

  buildMonthMessage() {
    const stats = this.orderService.getStats();
    const month = stats.periods.month;
    const monthStart = `${stats.monthPrefix}-01`;
    const { orders } = this.orderService.listOrders({
      dateFrom: monthStart,
      dateTo: stats.todayDate,
      limit: 100
    });

    const categoryTotals = new Map();
    for (const ord of orders) {
      if (ord.paymentStatusKey === 'cancelled') continue;
      for (const item of ord.items) {
        const prev = categoryTotals.get(item.category) || { qty: 0, rev: 0 };
        prev.qty += item.quantity;
        prev.rev += item.totalPrice;
        categoryTotals.set(item.category, prev);
      }
    }

    const sortedCats = Array.from(categoryTotals.entries()).sort((a, b) => b[1].rev - a[1].rev);

    const lines = [
      `🗓 <b>ПРОДАЖИ ЗА МЕСЯЦ (${stats.monthPrefix})</b>`,
      '',
      `📦 Заказов: <b>${month.ordersCount}</b>`,
      `🛍 Товаров продано: <b>${month.itemsSold} шт.</b>`,
      `💰 Выручка за месяц: <b>${formatUZS(month.revenue)}</b>`
    ];

    if (sortedCats.length > 0) {
      lines.push('', '🏷 <b>Категории за месяц:</b>');
      sortedCats.slice(0, 6).forEach(([catName, info], idx) => {
        lines.push(`${idx + 1}. ${escapeHtml(catName)} — ${formatUZS(info.rev)} (${info.qty} шт.)`);
      });
    }

    return lines.join('\n');
  }

  buildOrdersMessage() {
    const { orders, total } = this.orderService.listOrders({ limit: 10 });
    if (orders.length === 0) {
      return '📦 <b>История заказов</b>\n\nЗаказов пока нет.';
    }

    const lines = [`📦 <b>ПОСЛЕДНИЕ ЗАКАЗЫ (показано ${orders.length} из ${total})</b>`, ''];
    for (const ord of orders) {
      const st = formatPaymentStatusLabel(ord.paymentStatus);
      const itemPreview = ord.items.map((i) => `${i.name} ×${i.quantity}`).join(', ');
      lines.push(
        `<b>#${escapeHtml(ord.orderNumber)}</b> | ${escapeHtml(ord.customer.name)} (<code>${escapeHtml(ord.customer.id)}</code>)\n` +
        `Товары: ${escapeHtml(itemPreview)}\n` +
        `Сумма: <b>${formatUZS(ord.totalAmount)}</b> | ${escapeHtml(ord.paymentMethod)} | ${st.emoji} ${escapeHtml(st.label)}\n` +
        `🕒 ${ord.purchaseDateDisplay} ${ord.purchaseTimeDisplay}\n`
      );
    }

    return lines.join('\n');
  }

  buildCategoriesMessage() {
    const categories = this.categoryService.listCategories();
    const lines = [`🏷 <b>КАТЕГОРИИ ТОВАРОВ (${categories.length})</b>`, ''];

    categories.forEach((cat, idx) => {
      const subs = cat.subcategories.slice(0, 4).map((s) => s.name).join(', ');
      const extraSubs = cat.subcategories.length > 4 ? ` (+${cat.subcategories.length - 4})` : '';
      const salesInfo = cat.soldItems > 0 ? ` — <b>${formatUZS(cat.revenue)}</b> (${cat.soldItems} шт.)` : '';
      lines.push(`${idx + 1}. <b>${escapeHtml(cat.name)}</b>${salesInfo}`);
      if (subs) {
        lines.push(`   ↳ ${escapeHtml(subs)}${extraSubs}`);
      }
    });

    return lines.join('\n');
  }

  buildCustomersMessage() {
    const { customers, total } = this.orderService.listCustomers({ limit: 15 });
    if (customers.length === 0) {
      return '👥 <b>Клиенты магазина</b>\n\nКлиентов пока нет.';
    }

    const lines = [`👥 <b>КЛИЕНТЫ МАГАЗИНА (${total})</b>`, ''];
    customers.forEach((c, idx) => {
      const cats = c.categories.length > 0 ? c.categories.join(', ') : '—';
      lines.push(
        `${idx + 1}. <b>${escapeHtml(c.name)}</b> (ID: <code>${escapeHtml(c.id)}</code>)\n` +
        `   Заказов: ${c.totalOrders} | Потрачено: <b>${formatUZS(c.totalSpent)}</b>\n` +
        `   Категории: ${escapeHtml(cats)}`
      );
    });

    lines.push('', 'ℹ️ Для подробной истории отправьте: <code>/customer ID</code>');
    return lines.join('\n');
  }

  buildCustomerDetailMessage(customerIdArg) {
    if (!customerIdArg) {
      return '⚠️ Укажите ID клиента.\nПример: <code>/customer 123456789</code>';
    }

    const history = this.orderService.getCustomerHistory(customerIdArg);
    if (!history) {
      return `❌ Клиент с ID <code>${escapeHtml(customerIdArg)}</code> не найден.`;
    }

    const { customer, categories, orders } = history;
    const catList = categories.length > 0
      ? categories.map((c) => `${c.categoryName} (${formatUZS(c.totalSpent)})`).join(', ')
      : '—';

    const lines = [
      `👤 <b>ИСТОРИЯ КЛИЕНТА: ${escapeHtml(customer.name)}</b>`,
      `🆔 ID: <code>${escapeHtml(customer.id)}</code>`,
      `📦 Всего заказов: <b>${customer.totalOrders}</b>`,
      `💰 Общая сумма покупок: <b>${formatUZS(customer.totalSpent)}</b>`,
      `🏷 Категории: ${escapeHtml(catList)}`,
      ''
    ];

    if (orders.length === 0) {
      lines.push('У клиента пока нет заказов.');
    } else {
      lines.push(`<b>Заказы (${orders.length}):</b>`);
      orders.slice(0, 10).forEach((ord) => {
        const st = formatPaymentStatusLabel(ord.paymentStatus);
        const itemsText = ord.items
          .map((i) => `• ${escapeHtml(i.name)} (${escapeHtml(i.category)} / ${escapeHtml(i.subcategory)}) ×${i.quantity} — ${formatUZS(i.totalPrice)}`)
          .join('\n');
        lines.push(
          `\n📦 <b>#${escapeHtml(ord.orderNumber)}</b> — ${ord.purchaseDateDisplay} ${ord.purchaseTimeDisplay}\n` +
          `${itemsText}\n` +
          `💰 Итого: <b>${formatUZS(ord.totalAmount)}</b> | ${escapeHtml(ord.paymentMethod)} | ${st.emoji} ${escapeHtml(st.label)}`
        );
      });
    }

    return lines.join('\n');
  }

  buildTopProductsMessage() {
    const stats = this.orderService.getStats();
    if (stats.topProducts.length === 0) {
      return '🏆 <b>Самые продаваемые товары</b>\n\nДанных о продажах пока нет.';
    }

    const lines = ['🏆 <b>САМЫЕ ПРОДАВАЕМЫЕ ТОВАРЫ</b>', ''];
    stats.topProducts.slice(0, 10).forEach((prod, idx) => {
      lines.push(
        `${idx + 1}. <b>${escapeHtml(prod.productName)}</b>\n` +
        `   Категория: ${escapeHtml(prod.categoryName)} (${escapeHtml(prod.subcategoryName)})\n` +
        `   Продано: <b>${prod.totalQuantity} шт.</b> | Выручка: <b>${formatUZS(prod.totalRevenue)}</b>`
      );
    });

    return lines.join('\n');
  }
}

module.exports = BotCommandHandler;
