const express = require('express');
const { requireApiOrAdminAuth } = require('../middleware/auth');
const { validateOrderPayload } = require('../utils/validators');

/**
 * Создаёт роутер заказов (/api/orders).
 * @param {object} deps
 * @param {import('../services/orderService')} deps.orderService
 * @param {import('../bot/notifications').NotificationService} deps.notificationService
 */
function createOrdersRouter({ orderService, notificationService }) {
  const router = express.Router();

  // Приём нового заказа от магазина (с защитой от дублирования и уведомлением после сохранения)
  router.post('/', requireApiOrAdminAuth, async (req, res) => {
    try {
      const validation = validateOrderPayload(req.body);
      if (!validation.valid) {
        return res.status(400).json({
          ok: false,
          error: 'Ошибка валидации заказа.',
          details: validation.errors
        });
      }

      const { order, duplicate } = orderService.createOrder(validation.data);

      if (duplicate) {
        return res.status(200).json({
          ok: true,
          duplicate: true,
          message: 'Заказ уже был зарегистрирован ранее. Повторное уведомление не отправлялось.',
          order,
          notification: {
            sent: order.telegramNotified,
            skipped: true,
            status: order.notificationStatus
          }
        });
      }

      // Отправляем Telegram-уведомление ТОЛЬКО после успешного сохранения заказа в SQLite
      const notificationResult = await notificationService.notifyNewOrder(order);
      const updatedOrder = orderService.getOrderById(order.id);

      return res.status(201).json({
        ok: true,
        duplicate: false,
        order: updatedOrder,
        notification: notificationResult
      });
    } catch (err) {
      console.error('[POST /api/orders] Ошибка:', err.message);
      return res.status(500).json({
        ok: false,
        error: 'Не удалось сохранить заказ.'
      });
    }
  });

  // Список заказов
  router.get('/', requireApiOrAdminAuth, (req, res) => {
    try {
      const { search, status, categoryId, dateFrom, dateTo, limit, offset } = req.query;
      const result = orderService.listOrders({
        search,
        status,
        categoryId: categoryId ? Number(categoryId) : null,
        dateFrom,
        dateTo,
        limit,
        offset
      });
      return res.json({ ok: true, ...result });
    } catch (err) {
      console.error('[GET /api/orders] Ошибка:', err.message);
      return res.status(500).json({ ok: false, error: 'Не удалось получить список заказов.' });
    }
  });

  // Детали конкретного заказа
  router.get('/:id', requireApiOrAdminAuth, (req, res) => {
    try {
      const order = orderService.getOrderById(req.params.id);
      if (!order) {
        return res.status(404).json({ ok: false, error: 'Заказ не найден.' });
      }
      return res.json({ ok: true, order });
    } catch (err) {
      console.error('[GET /api/orders/:id] Ошибка:', err.message);
      return res.status(500).json({ ok: false, error: 'Не удалось получить данные заказа.' });
    }
  });

  // Обновление статуса оплаты заказа
  router.patch('/:id/status', requireApiOrAdminAuth, (req, res) => {
    try {
      const paymentStatus = req.body && req.body.paymentStatus;
      if (!paymentStatus || typeof paymentStatus !== 'string') {
        return res.status(400).json({ ok: false, error: 'Укажите новый статус оплаты (paymentStatus).' });
      }
      const updated = orderService.updateOrderStatus(req.params.id, paymentStatus);
      if (!updated) {
        return res.status(404).json({ ok: false, error: 'Заказ не найден.' });
      }
      return res.json({ ok: true, order: updated });
    } catch (err) {
      console.error('[PATCH /api/orders/:id/status] Ошибка:', err.message);
      return res.status(500).json({ ok: false, error: 'Не удалось обновить статус заказа.' });
    }
  });

  return router;
}

module.exports = createOrdersRouter;
