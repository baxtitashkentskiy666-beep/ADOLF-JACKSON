const {
  DEFAULT_TIMEZONE,
  getZonedDateParts,
  getOffsetIsoDate,
  formatPaymentStatusLabel
} = require('../utils/formatters');

/**
 * Сервис управления заказами, историей клиентов, товарами и статистикой продаж.
 */
class OrderService {
  /**
   * @param {import('better-sqlite3').Database} db
   * @param {import('./categoryService')} categoryService
   */
  constructor(db, categoryService) {
    this.db = db;
    this.categoryService = categoryService;
  }

  getTimezone() {
    const row = this.db.prepare("SELECT value FROM settings WHERE key = 'timezone'").get();
    return (row && row.value) || DEFAULT_TIMEZONE;
  }

  /**
   * Генерирует следующий номер заказа (начиная с 10001).
   */
  generateOrderNumber() {
    const row = this.db.prepare(`
      SELECT MAX(CAST(order_number AS INTEGER)) AS max_num
      FROM orders
      WHERE order_number GLOB '[0-9]*'
    `).get();
    const base = Math.max(10000, Number(row?.max_num || 10000));
    return String(base + 1);
  }

  /**
   * Пересчитывает агрегированные показатели клиента по всем его неотменённым заказам.
   * @param {number} customerId
   */
  recalculateCustomerStats(customerId) {
    const agg = this.db.prepare(`
      SELECT
        COUNT(CASE WHEN payment_status_key != 'cancelled' THEN 1 END) AS total_orders,
        COALESCE(SUM(CASE WHEN payment_status_key != 'cancelled' THEN total_amount ELSE 0 END), 0) AS total_spent,
        MIN(purchased_at) AS first_purchase_at,
        MAX(purchased_at) AS last_purchase_at
      FROM orders
      WHERE customer_id = ?
    `).get(customerId);

    this.db.prepare(`
      UPDATE customers
      SET total_orders = ?, total_spent = ?, first_purchase_at = ?, last_purchase_at = ?, updated_at = ?
      WHERE id = ?
    `).run(
      agg.total_orders || 0,
      agg.total_spent || 0,
      agg.first_purchase_at || null,
      agg.last_purchase_at || null,
      new Date().toISOString(),
      customerId
    );
  }

  /**
   * Создаёт заказ в транзакции SQLite с защитой от дубликатов.
   * @param {object} payload - Валидированные данные заказа из validateOrderPayload
   * @returns {{ order: object, duplicate: boolean }}
   */
  createOrder(payload) {
    const tz = this.getTimezone();
    const nowIso = new Date().toISOString();
    const dateParts = getZonedDateParts(payload.purchasedAt || new Date(), tz);
    const statusInfo = formatPaymentStatusLabel(payload.paymentStatus);

    const tx = this.db.transaction(() => {
      // 1. Защита от дублирования заказа по orderNumber или idempotencyKey
      if (payload.idempotencyKey) {
        const dupByKey = this.db
          .prepare('SELECT id FROM orders WHERE idempotency_key = ?')
          .get(payload.idempotencyKey);
        if (dupByKey) {
          return { orderId: dupByKey.id, duplicate: true };
        }
      }

      const orderNumber = payload.orderNumber || this.generateOrderNumber();
      const dupByNumber = this.db
        .prepare('SELECT id FROM orders WHERE order_number = ?')
        .get(orderNumber);
      if (dupByNumber) {
        return { orderId: dupByNumber.id, duplicate: true };
      }

      // 2. Поиск или создание клиента (при повторной покупке привязывается к существующему клиенту)
      let customer = this.db
        .prepare('SELECT * FROM customers WHERE external_id = ?')
        .get(payload.customer.id);

      if (!customer) {
        const custRes = this.db.prepare(`
          INSERT INTO customers (external_id, name, phone, total_orders, total_spent, first_purchase_at, last_purchase_at, created_at, updated_at)
          VALUES (?, ?, ?, 0, 0, ?, ?, ?, ?)
        `).run(
          payload.customer.id,
          payload.customer.name,
          payload.customer.phone || null,
          dateParts.isoUtc,
          dateParts.isoUtc,
          nowIso,
          nowIso
        );
        customer = this.db.prepare('SELECT * FROM customers WHERE id = ?').get(custRes.lastInsertRowid);
      } else {
        this.db.prepare(`
          UPDATE customers
          SET name = ?, phone = COALESCE(?, phone), updated_at = ?
          WHERE id = ?
        `).run(payload.customer.name, payload.customer.phone || null, nowIso, customer.id);
      }

      // 3. Разрешение категорий/подкатегорий и подсчёт итогов
      const preparedItems = [];
      let totalAmount = 0;
      let totalItems = 0;

      for (const item of payload.items) {
        const resolved = this.categoryService.resolveCategoryAndSubcategory({
          categoryId: item.categoryId,
          categoryName: item.category,
          subcategoryId: item.subcategoryId,
          subcategoryName: item.subcategory
        });

        const lineTotal = item.unitPrice * item.quantity;
        totalAmount += lineTotal;
        totalItems += item.quantity;

        // Обновление/создание товара в каталоге
        let product = this.db
          .prepare('SELECT * FROM products WHERE name = ? AND category_id = ?')
          .get(item.name, resolved.category.id);

        if (!product) {
          const prodRes = this.db.prepare(`
            INSERT INTO products (name, category_id, subcategory_id, price, sku, total_sold, total_revenue, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            item.name,
            resolved.category.id,
            resolved.subcategory ? resolved.subcategory.id : null,
            item.unitPrice,
            item.sku || null,
            statusInfo.key !== 'cancelled' ? item.quantity : 0,
            statusInfo.key !== 'cancelled' ? lineTotal : 0,
            nowIso,
            nowIso
          );
          product = this.db.prepare('SELECT * FROM products WHERE id = ?').get(prodRes.lastInsertRowid);
        } else if (statusInfo.key !== 'cancelled') {
          this.db.prepare(`
            UPDATE products
            SET price = ?,
                subcategory_id = COALESCE(?, subcategory_id),
                total_sold = total_sold + ?,
                total_revenue = total_revenue + ?,
                updated_at = ?
            WHERE id = ?
          `).run(
            item.unitPrice,
            resolved.subcategory ? resolved.subcategory.id : null,
            item.quantity,
            lineTotal,
            nowIso,
            product.id
          );
        }

        preparedItems.push({
          productId: product.id,
          productName: item.name,
          categoryId: resolved.category.id,
          categoryName: resolved.category.name,
          subcategoryId: resolved.subcategory ? resolved.subcategory.id : null,
          subcategoryName: resolved.subcategoryName,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          totalPrice: lineTotal
        });
      }

      // 4. Сохранение заказа
      const orderRes = this.db.prepare(`
        INSERT INTO orders (
          order_number, idempotency_key, customer_id, customer_external_id, customer_name,
          total_amount, total_items, currency, payment_method, payment_status, payment_status_key,
          purchased_at, purchase_date, purchase_date_display, purchase_time_display,
          telegram_notified, notification_status, notes, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'pending', ?, ?)
      `).run(
        orderNumber,
        payload.idempotencyKey || null,
        customer.id,
        payload.customer.id,
        payload.customer.name,
        totalAmount,
        totalItems,
        payload.currency || 'UZS',
        payload.paymentMethod,
        statusInfo.label,
        statusInfo.key,
        dateParts.isoUtc,
        dateParts.isoDate,
        dateParts.displayDate,
        dateParts.displayTime,
        payload.notes || null,
        nowIso
      );

      const orderId = Number(orderRes.lastInsertRowid);

      const insertItem = this.db.prepare(`
        INSERT INTO order_items (
          order_id, product_id, product_name, category_id, category_name,
          subcategory_id, subcategory_name, unit_price, quantity, total_price
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const item of preparedItems) {
        insertItem.run(
          orderId,
          item.productId,
          item.productName,
          item.categoryId,
          item.categoryName,
          item.subcategoryId,
          item.subcategoryName,
          item.unitPrice,
          item.quantity,
          item.totalPrice
        );
      }

      // 5. Обновление агрегатов клиента
      this.recalculateCustomerStats(customer.id);

      return { orderId, duplicate: false };
    });

    const result = tx();
    const order = this.getOrderById(result.orderId);
    return { order, duplicate: result.duplicate };
  }

  /**
   * Сохраняет результат отправки Telegram-уведомления для заказа.
   */
  markNotificationResult(orderId, { sent, messageId = null, error = null, status = null }) {
    const nowIso = new Date().toISOString();
    const finalStatus = status || (sent ? 'sent' : 'failed');
    this.db.prepare(`
      UPDATE orders
      SET telegram_notified = ?,
          telegram_message_id = COALESCE(?, telegram_message_id),
          notification_status = ?,
          notification_error = ?,
          notified_at = CASE WHEN ? = 1 THEN ? ELSE notified_at END
      WHERE id = ?
    `).run(
      sent ? 1 : 0,
      messageId,
      finalStatus,
      error ? String(error).slice(0, 500) : null,
      sent ? 1 : 0,
      nowIso,
      orderId
    );
    return this.getOrderById(orderId);
  }

  /**
   * Возвращает заказ со всеми позициями по внутреннему ID или order_number.
   */
  getOrderById(idOrNumber) {
    const key = String(idOrNumber || '').replace(/^#/, '');
    const order = this.db.prepare(`
      SELECT o.*, c.phone AS customer_phone, c.total_orders AS customer_total_orders, c.total_spent AS customer_total_spent
      FROM orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE o.id = ? OR o.order_number = ?
    `).get(Number.isInteger(Number(key)) ? Number(key) : -1, key);

    if (!order) return null;

    const items = this.db.prepare(`
      SELECT *
      FROM order_items
      WHERE order_id = ?
      ORDER BY id ASC
    `).all(order.id);

    return this.formatOrderRecord(order, items);
  }

  formatOrderRecord(order, items = []) {
    return {
      id: order.id,
      orderNumber: order.order_number,
      idempotencyKey: order.idempotency_key,
      customer: {
        id: order.customer_external_id,
        internalId: order.customer_id,
        name: order.customer_name,
        phone: order.customer_phone || null,
        totalOrders: order.customer_total_orders,
        totalSpent: order.customer_total_spent
      },
      items: items.map((item) => ({
        id: item.id,
        productId: item.product_id,
        name: item.product_name,
        categoryId: item.category_id,
        category: item.category_name,
        subcategoryId: item.subcategory_id,
        subcategory: item.subcategory_name,
        unitPrice: item.unit_price,
        quantity: item.quantity,
        totalPrice: item.total_price
      })),
      totalAmount: order.total_amount,
      totalItems: order.total_items,
      currency: order.currency,
      paymentMethod: order.payment_method,
      paymentStatus: order.payment_status,
      paymentStatusKey: order.payment_status_key,
      purchasedAt: order.purchased_at,
      purchaseDate: order.purchase_date,
      purchaseDateDisplay: order.purchase_date_display,
      purchaseTimeDisplay: order.purchase_time_display,
      telegramNotified: Boolean(order.telegram_notified),
      telegramMessageId: order.telegram_message_id,
      notificationStatus: order.notification_status,
      notificationError: order.notification_error,
      notifiedAt: order.notified_at,
      notes: order.notes,
      createdAt: order.created_at
    };
  }

  /**
   * Список заказов с фильтрацией и пагинацией.
   */
  listOrders({ search = '', status = '', categoryId = null, dateFrom = '', dateTo = '', limit = 50, offset = 0 } = {}) {
    const conditions = [];
    const params = [];

    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push(`(
        o.order_number LIKE ? OR
        o.customer_name LIKE ? OR
        o.customer_external_id LIKE ? OR
        EXISTS (SELECT 1 FROM order_items oi2 WHERE oi2.order_id = o.id AND oi2.product_name LIKE ?)
      )`);
      params.push(q, q, q, q);
    }

    if (status && status.trim()) {
      const statusInfo = formatPaymentStatusLabel(status);
      conditions.push('o.payment_status_key = ?');
      params.push(statusInfo.key);
    }

    if (categoryId) {
      conditions.push('EXISTS (SELECT 1 FROM order_items oi3 WHERE oi3.order_id = o.id AND oi3.category_id = ?)');
      params.push(Number(categoryId));
    }

    if (dateFrom) {
      conditions.push('o.purchase_date >= ?');
      params.push(dateFrom);
    }

    if (dateTo) {
      conditions.push('o.purchase_date <= ?');
      params.push(dateTo);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const safeOffset = Math.max(Number(offset) || 0, 0);

    const total = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM orders o ${whereClause}`)
      .get(...params).cnt;

    const rows = this.db.prepare(`
      SELECT o.*, c.phone AS customer_phone, c.total_orders AS customer_total_orders, c.total_spent AS customer_total_spent
      FROM orders o
      JOIN customers c ON c.id = o.customer_id
      ${whereClause}
      ORDER BY o.purchased_at DESC, o.id DESC
      LIMIT ? OFFSET ?
    `).all(...params, safeLimit, safeOffset);

    const getItems = this.db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC');
    const orders = rows.map((row) => this.formatOrderRecord(row, getItems.all(row.id)));

    return { orders, total, limit: safeLimit, offset: safeOffset };
  }

  /**
   * Обновляет статус оплаты заказа.
   */
  updateOrderStatus(idOrNumber, newStatus) {
    const existing = this.getOrderById(idOrNumber);
    if (!existing) return null;

    const statusInfo = formatPaymentStatusLabel(newStatus);
    this.db.prepare(`
      UPDATE orders
      SET payment_status = ?, payment_status_key = ?
      WHERE id = ?
    `).run(statusInfo.label, statusInfo.key, existing.id);

    this.recalculateCustomerStats(existing.customer.internalId);
    return this.getOrderById(existing.id);
  }

  /**
   * Список клиентов с категориями покупок и общей суммой.
   */
  listCustomers({ search = '', limit = 100, offset = 0 } = {}) {
    const conditions = [];
    const params = [];

    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push('(c.name LIKE ? OR c.external_id LIKE ? OR COALESCE(c.phone, "") LIKE ?)');
      params.push(q, q, q);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
    const safeOffset = Math.max(Number(offset) || 0, 0);

    const total = this.db.prepare(`SELECT COUNT(*) AS cnt FROM customers c ${whereClause}`).get(...params).cnt;
    const rows = this.db.prepare(`
      SELECT
        c.*,
        COALESCE((
          SELECT GROUP_CONCAT(DISTINCT oi.category_name)
          FROM orders o
          JOIN order_items oi ON oi.order_id = o.id
          WHERE o.customer_id = c.id AND o.payment_status_key != 'cancelled'
        ), '') AS categories_csv,
        COALESCE((
          SELECT SUM(oi.quantity)
          FROM orders o
          JOIN order_items oi ON oi.order_id = o.id
          WHERE o.customer_id = c.id AND o.payment_status_key != 'cancelled'
        ), 0) AS total_items
      FROM customers c
      ${whereClause}
      ORDER BY c.total_spent DESC, c.last_purchase_at DESC, c.id DESC
      LIMIT ? OFFSET ?
    `).all(...params, safeLimit, safeOffset);

    const customers = rows.map((r) => ({
      id: r.external_id,
      internalId: r.id,
      name: r.name,
      phone: r.phone,
      totalOrders: r.total_orders,
      totalItems: r.total_items,
      totalSpent: r.total_spent,
      categories: r.categories_csv ? r.categories_csv.split(',').filter(Boolean) : [],
      firstPurchaseAt: r.first_purchase_at,
      lastPurchaseAt: r.last_purchase_at,
      createdAt: r.created_at
    }));

    return { customers, total, limit: safeLimit, offset: safeOffset };
  }

  /**
   * Полная история покупок конкретного клиента по external_id или внутреннему id.
   */
  getCustomerHistory(customerId) {
    const key = String(customerId || '').trim();
    const customer = this.db.prepare(`
      SELECT * FROM customers
      WHERE external_id = ? OR id = ?
    `).get(key, Number.isInteger(Number(key)) ? Number(key) : -1);

    if (!customer) return null;

    const orderRows = this.db.prepare(`
      SELECT o.*, c.phone AS customer_phone, c.total_orders AS customer_total_orders, c.total_spent AS customer_total_spent
      FROM orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE o.customer_id = ?
      ORDER BY o.purchased_at DESC, o.id DESC
    `).all(customer.id);

    const getItems = this.db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC');
    const orders = orderRows.map((row) => this.formatOrderRecord(row, getItems.all(row.id)));

    const categoryBreakdown = this.db.prepare(`
      SELECT
        oi.category_id AS categoryId,
        oi.category_name AS categoryName,
        SUM(oi.quantity) AS itemsCount,
        SUM(oi.total_price) AS totalSpent
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.customer_id = ? AND o.payment_status_key != 'cancelled'
      GROUP BY oi.category_id, oi.category_name
      ORDER BY totalSpent DESC
    `).all(customer.id);

    const purchasedProducts = this.db.prepare(`
      SELECT
        oi.product_name AS productName,
        oi.category_name AS categoryName,
        oi.subcategory_name AS subcategoryName,
        SUM(oi.quantity) AS quantity,
        SUM(oi.total_price) AS totalSpent
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.customer_id = ? AND o.payment_status_key != 'cancelled'
      GROUP BY oi.product_name, oi.category_name, oi.subcategory_name
      ORDER BY quantity DESC, totalSpent DESC
    `).all(customer.id);

    return {
      customer: {
        id: customer.external_id,
        internalId: customer.id,
        name: customer.name,
        phone: customer.phone,
        totalOrders: customer.total_orders,
        totalSpent: customer.total_spent,
        firstPurchaseAt: customer.first_purchase_at,
        lastPurchaseAt: customer.last_purchase_at
      },
      categories: categoryBreakdown,
      products: purchasedProducts,
      orders
    };
  }

  /**
   * Каталог товаров для админ-панели.
   */
  listProducts({ search = '', categoryId = null } = {}) {
    const conditions = [];
    const params = [];

    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push('(p.name LIKE ? OR COALESCE(p.sku, "") LIKE ?)');
      params.push(q, q);
    }

    if (categoryId) {
      conditions.push('p.category_id = ?');
      params.push(Number(categoryId));
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    return this.db.prepare(`
      SELECT
        p.id,
        p.name,
        p.category_id AS categoryId,
        c.name AS categoryName,
        p.subcategory_id AS subcategoryId,
        COALESCE(s.name, 'Общая') AS subcategoryName,
        p.price,
        p.sku,
        p.total_sold AS totalSold,
        p.total_revenue AS totalRevenue,
        p.created_at AS createdAt,
        p.updated_at AS updatedAt
      FROM products p
      JOIN categories c ON c.id = p.category_id
      LEFT JOIN subcategories s ON s.id = p.subcategory_id
      ${whereClause}
      ORDER BY p.total_revenue DESC, p.id DESC
    `).all(...params);
  }

  /**
   * Создаёт товар в каталоге вручную.
   */
  createProduct({ name, categoryId, categoryName, subcategoryId, subcategoryName, price, sku = null }) {
    const cleanName = String(name || '').trim();
    if (!cleanName || cleanName.length > 180) {
      throw new Error('Название товара обязательно (от 1 до 180 символов).');
    }
    const numPrice = Math.round(Number(price));
    if (!Number.isFinite(numPrice) || numPrice < 0) {
      throw new Error('Цена товара должна быть неотрицательным числом.');
    }

    const resolved = this.categoryService.resolveCategoryAndSubcategory({
      categoryId,
      categoryName,
      subcategoryId,
      subcategoryName
    });

    const nowIso = new Date().toISOString();
    const existing = this.db
      .prepare('SELECT * FROM products WHERE name = ? AND category_id = ?')
      .get(cleanName, resolved.category.id);

    if (existing) {
      this.db.prepare(`
        UPDATE products
        SET price = ?, subcategory_id = ?, sku = COALESCE(?, sku), updated_at = ?
        WHERE id = ?
      `).run(
        numPrice,
        resolved.subcategory ? resolved.subcategory.id : null,
        sku ? String(sku).trim() : null,
        nowIso,
        existing.id
      );
      return this.listProducts().find((p) => p.id === existing.id);
    }

    const res = this.db.prepare(`
      INSERT INTO products (name, category_id, subcategory_id, price, sku, total_sold, total_revenue, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)
    `).run(
      cleanName,
      resolved.category.id,
      resolved.subcategory ? resolved.subcategory.id : null,
      numPrice,
      sku ? String(sku).trim() : null,
      nowIso,
      nowIso
    );

    return this.listProducts().find((p) => p.id === Number(res.lastInsertRowid));
  }

  /**
   * Сводная статистика продаж за всё время, день, неделю, месяц, по категориям и товарам.
   */
  getStats({ days = 14 } = {}) {
    const tz = this.getTimezone();
    const todayDate = getZonedDateParts(new Date(), tz).isoDate;
    const weekAgoDate = getOffsetIsoDate(-6, tz);
    const monthPrefix = todayDate.slice(0, 7); // YYYY-MM

    const overall = this.db.prepare(`
      SELECT
        COUNT(CASE WHEN payment_status_key != 'cancelled' THEN 1 END) AS totalOrders,
        COUNT(*) AS allOrdersCount,
        COALESCE(SUM(CASE WHEN payment_status_key != 'cancelled' THEN total_amount ELSE 0 END), 0) AS totalRevenue,
        COALESCE(SUM(CASE WHEN payment_status_key = 'paid' THEN total_amount ELSE 0 END), 0) AS paidRevenue,
        COALESCE(SUM(CASE WHEN payment_status_key = 'pending' THEN total_amount ELSE 0 END), 0) AS pendingRevenue,
        COALESCE(SUM(CASE WHEN payment_status_key != 'cancelled' THEN total_items ELSE 0 END), 0) AS totalItemsSold
      FROM orders
    `).get();

    const customersCount = this.db.prepare('SELECT COUNT(*) AS cnt FROM customers').get().cnt;

    const today = this.db.prepare(`
      SELECT
        COUNT(CASE WHEN payment_status_key != 'cancelled' THEN 1 END) AS ordersCount,
        COALESCE(SUM(CASE WHEN payment_status_key != 'cancelled' THEN total_amount ELSE 0 END), 0) AS revenue,
        COALESCE(SUM(CASE WHEN payment_status_key != 'cancelled' THEN total_items ELSE 0 END), 0) AS itemsSold
      FROM orders
      WHERE purchase_date = ?
    `).get(todayDate);

    const week = this.db.prepare(`
      SELECT
        COUNT(CASE WHEN payment_status_key != 'cancelled' THEN 1 END) AS ordersCount,
        COALESCE(SUM(CASE WHEN payment_status_key != 'cancelled' THEN total_amount ELSE 0 END), 0) AS revenue,
        COALESCE(SUM(CASE WHEN payment_status_key != 'cancelled' THEN total_items ELSE 0 END), 0) AS itemsSold
      FROM orders
      WHERE purchase_date >= ? AND purchase_date <= ?
    `).get(weekAgoDate, todayDate);

    const month = this.db.prepare(`
      SELECT
        COUNT(CASE WHEN payment_status_key != 'cancelled' THEN 1 END) AS ordersCount,
        COALESCE(SUM(CASE WHEN payment_status_key != 'cancelled' THEN total_amount ELSE 0 END), 0) AS revenue,
        COALESCE(SUM(CASE WHEN payment_status_key != 'cancelled' THEN total_items ELSE 0 END), 0) AS itemsSold
      FROM orders
      WHERE substr(purchase_date, 1, 7) = ?
    `).get(monthPrefix);

    const categorySales = this.db.prepare(`
      SELECT
        c.id AS categoryId,
        c.name AS categoryName,
        COUNT(DISTINCT o.id) AS ordersCount,
        COALESCE(SUM(oi.quantity), 0) AS itemsSold,
        COALESCE(SUM(oi.total_price), 0) AS revenue
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN categories c ON c.id = oi.category_id
      WHERE o.payment_status_key != 'cancelled'
      GROUP BY c.id, c.name
      ORDER BY revenue DESC, itemsSold DESC
    `).all();

    const topProducts = this.db.prepare(`
      SELECT
        oi.product_name AS productName,
        oi.category_name AS categoryName,
        oi.subcategory_name AS subcategoryName,
        SUM(oi.quantity) AS totalQuantity,
        SUM(oi.total_price) AS totalRevenue,
        COUNT(DISTINCT oi.order_id) AS ordersCount
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.payment_status_key != 'cancelled'
      GROUP BY oi.product_name, oi.category_name, oi.subcategory_name
      ORDER BY totalQuantity DESC, totalRevenue DESC
      LIMIT 15
    `).all();

    const paymentMethods = this.db.prepare(`
      SELECT
        payment_method AS method,
        COUNT(*) AS ordersCount,
        COALESCE(SUM(total_amount), 0) AS revenue
      FROM orders
      WHERE payment_status_key != 'cancelled'
      GROUP BY payment_method
      ORDER BY revenue DESC
    `).all();

    const safeDays = Math.min(Math.max(Number(days) || 14, 1), 90);
    const startChartDate = getOffsetIsoDate(-(safeDays - 1), tz);
    const rawDaily = this.db.prepare(`
      SELECT
        purchase_date AS date,
        COUNT(CASE WHEN payment_status_key != 'cancelled' THEN 1 END) AS ordersCount,
        COALESCE(SUM(CASE WHEN payment_status_key != 'cancelled' THEN total_amount ELSE 0 END), 0) AS revenue,
        COALESCE(SUM(CASE WHEN payment_status_key != 'cancelled' THEN total_items ELSE 0 END), 0) AS itemsSold
      FROM orders
      WHERE purchase_date >= ? AND purchase_date <= ?
      GROUP BY purchase_date
      ORDER BY purchase_date ASC
    `).all(startChartDate, todayDate);

    const dailyMap = new Map(rawDaily.map((r) => [r.date, r]));
    const dailySeries = [];
    for (let offset = -(safeDays - 1); offset <= 0; offset += 1) {
      const iso = getOffsetIsoDate(offset, tz);
      const found = dailyMap.get(iso);
      const [, m, d] = iso.split('-');
      dailySeries.push({
        date: iso,
        label: `${d}.${m}`,
        ordersCount: found ? found.ordersCount : 0,
        revenue: found ? found.revenue : 0,
        itemsSold: found ? found.itemsSold : 0
      });
    }

    const avgOrderValue = overall.totalOrders > 0
      ? Math.round(overall.totalRevenue / overall.totalOrders)
      : 0;

    return {
      currency: 'UZS',
      timezone: tz,
      todayDate,
      monthPrefix,
      overview: {
        totalRevenue: overall.totalRevenue,
        paidRevenue: overall.paidRevenue,
        pendingRevenue: overall.pendingRevenue,
        totalOrders: overall.totalOrders,
        allOrdersCount: overall.allOrdersCount,
        totalItemsSold: overall.totalItemsSold,
        averageOrderValue: avgOrderValue,
        totalCustomers: customersCount
      },
      periods: {
        today: {
          date: todayDate,
          ordersCount: today.ordersCount,
          revenue: today.revenue,
          itemsSold: today.itemsSold
        },
        week: {
          from: weekAgoDate,
          to: todayDate,
          ordersCount: week.ordersCount,
          revenue: week.revenue,
          itemsSold: week.itemsSold
        },
        month: {
          month: monthPrefix,
          ordersCount: month.ordersCount,
          revenue: month.revenue,
          itemsSold: month.itemsSold
        }
      },
      popularCategories: categorySales,
      topProducts,
      paymentMethods,
      dailySeries
    };
  }
}

module.exports = OrderService;
