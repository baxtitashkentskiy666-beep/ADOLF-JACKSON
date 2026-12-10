const express = require('express');
const { verifyTelegramWebhookSecret } = require('../middleware/auth');
const { processTelegramUpdate } = require('../bot/updateProcessor');

/**
 * Создаёт роутер Telegram Webhook (POST /webhook/telegram).
 * @param {object} deps
 * @param {import('better-sqlite3').Database} deps.db
 * @param {import('../bot/commands')} deps.commandHandler
 */
function createWebhookRouter({ db, commandHandler }) {
  const router = express.Router();

  router.post('/telegram', verifyTelegramWebhookSecret, async (req, res) => {
    try {
      const update = req.body;
      if (!update || typeof update !== 'object' || typeof update.update_id !== 'number') {
        return res.status(400).json({
          ok: false,
          error: 'Некорректное обновление Telegram: отсутствует числовой update_id.'
        });
      }

      const result = await processTelegramUpdate({ db, commandHandler, update });
      return res.status(200).json(result);
    } catch (err) {
      console.error('[Webhook /webhook/telegram] Ошибка обработки:', err.message);
      return res.status(500).json({
        ok: false,
        error: 'Внутренняя ошибка при обработке Webhook.'
      });
    }
  });

  return router;
}

module.exports = createWebhookRouter;
