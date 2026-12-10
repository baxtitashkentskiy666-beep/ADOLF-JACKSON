require('dotenv').config();
const TelegramClient = require('../src/bot/telegramClient');
const { validateHttpsWebhookUrl } = require('../src/utils/validators');

async function main() {
  const webhookUrl = process.argv[2] || process.env.WEBHOOK_URL;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

  const check = validateHttpsWebhookUrl(webhookUrl);
  if (!check.valid) {
    console.error('❌ Ошибка:', check.reason);
    process.exit(1);
  }

  if (!secret || secret.length < 8) {
    console.error('❌ Задайте TELEGRAM_WEBHOOK_SECRET (минимум 8 символов) в .env');
    process.exit(1);
  }

  const client = new TelegramClient();
  if (!client.isConfigured()) {
    console.error('❌ Задайте TELEGRAM_BOT_TOKEN в .env');
    process.exit(1);
  }

  console.log(`📡 Регистрация HTTPS Webhook: ${check.url}`);
  await client.setWebhook(check.url, secret);
  const info = await client.getWebhookInfo();
  console.log('✅ Webhook успешно установлен:');
  console.log(JSON.stringify(info, null, 2));
}

main().catch((err) => {
  console.error('❌ Не удалось установить Webhook:', err.message);
  process.exit(1);
});
