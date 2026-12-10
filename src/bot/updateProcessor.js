/**
 * Обрабатывает входящее обновление Telegram с дедупликацией по update_id в SQLite.
 * Используется как для Webhook, так и для Long Polling.
 * @param {object} deps
 * @param {import('better-sqlite3').Database} deps.db
 * @param {import('./commands')} deps.commandHandler
 * @param {object} deps.update
 */
async function processTelegramUpdate({ db, commandHandler, update }) {
  if (!update || typeof update !== 'object' || typeof update.update_id !== 'number') {
    throw new Error('Некорректное обновление Telegram: отсутствует числовой update_id.');
  }

  const updateType = update.message ? 'message' : (update.edited_message ? 'edited_message' : 'other');
  const chatId = update.message?.chat?.id ?? update.edited_message?.chat?.id ?? null;

  const insertResult = db.prepare(`
    INSERT OR IGNORE INTO processed_webhook_updates (update_id, update_type, chat_id, received_at)
    VALUES (?, ?, ?, ?)
  `).run(update.update_id, updateType, chatId ? String(chatId) : null, new Date().toISOString());

  if (insertResult.changes === 0) {
    return {
      ok: true,
      duplicate: true,
      message: 'Обновление уже было обработано ранее.'
    };
  }

  const result = await commandHandler.handleUpdate(update);
  return {
    ok: true,
    duplicate: false,
    handled: result.handled,
    authorized: result.authorized,
    command: result.command || null
  };
}

module.exports = {
  processTelegramUpdate
};
