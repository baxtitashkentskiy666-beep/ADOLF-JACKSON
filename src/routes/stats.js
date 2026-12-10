const express = require('express');
const { requireApiOrAdminAuth } = require('../middleware/auth');

/**
 * Создаёт роутер статистики продаж (/api/stats).
 * @param {object} deps
 * @param {import('../services/orderService')} deps.orderService
 */
function createStatsRouter({ orderService }) {
  const router = express.Router();

  router.get('/', requireApiOrAdminAuth, (req, res) => {
    try {
      const days = req.query.days ? Number(req.query.days) : 14;
      const stats = orderService.getStats({ days });
      return res.json({ ok: true, ...stats });
    } catch (err) {
      console.error('[GET /api/stats] Ошибка:', err.message);
      return res.status(500).json({ ok: false, error: 'Не удалось рассчитать статистику.' });
    }
  });

  return router;
}

module.exports = createStatsRouter;
