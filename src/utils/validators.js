/**
 * Валидация входящих данных и защита от хранения чувствительных данных банковских карт.
 */

const FORBIDDEN_CARD_KEYS = new Set([
  'cardnumber',
  'card_number',
  'pan',
  'cvv',
  'cvc',
  'cvv2',
  'cvc2',
  'card_cvv',
  'card_expiry',
  'expiry',
  'exp_month',
  'exp_year',
  'pin',
  'cardholder',
  'card_data',
  'bank_card'
]);

/**
 * Проверяет строку по алгоритму Луна (для обнаружения номеров банковских карт).
 * @param {string} digits
 * @returns {boolean}
 */
function passesLuhn(digits) {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

/**
 * Рекурсивно ищет поля или значения, похожие на номера банковских карт / CVV.
 * @param {unknown} payload
 * @param {string} [path]
 * @returns {string|null}
 */
function detectBankCardData(payload, path = 'body') {
  if (payload === null || payload === undefined) return null;

  if (Array.isArray(payload)) {
    for (let i = 0; i < payload.length; i += 1) {
      const found = detectBankCardData(payload[i], `${path}[${i}]`);
      if (found) return found;
    }
    return null;
  }

  if (typeof payload === 'object') {
    for (const [key, value] of Object.entries(payload)) {
      const normalizedKey = key.toLowerCase().replace(/[\s-]/g, '_');
      if (FORBIDDEN_CARD_KEYS.has(normalizedKey)) {
        return `Запрещённое поле банковской карты: ${path}.${key}`;
      }
      const nested = detectBankCardData(value, `${path}.${key}`);
      if (nested) return nested;
    }
    return null;
  }

  if (typeof payload === 'string') {
    // Ищем последовательности из 13-19 цифр с возможными пробелами или дефисами
    const matches = payload.match(/(?:\d[\s-]?){13,19}/g);
    if (matches) {
      for (const m of matches) {
        const digits = m.replace(/\D/g, '');
        if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) {
          return `Обнаружены данные, похожие на номер банковской карты в ${path}`;
        }
      }
    }
  }

  return null;
}

/**
 * Валидирует входящий заказ от магазина.
 * @param {unknown} body
 * @returns {{ valid: boolean, errors: string[], data?: object }}
 */
function validateOrderPayload(body) {
  const errors = [];

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, errors: ['Тело запроса должно быть JSON-объектом.'] };
  }

  const cardLeak = detectBankCardData(body);
  if (cardLeak) {
    return {
      valid: false,
      errors: [`Нарушение политики безопасности: хранение данных банковских карт запрещено (${cardLeak}).`]
    };
  }

  const rawCustomer = body.customer && typeof body.customer === 'object' ? body.customer : null;
  const customerIdRaw = rawCustomer ? rawCustomer.id : body.customerId;
  const customerNameRaw = rawCustomer ? rawCustomer.name : body.customerName;
  const customerPhoneRaw = rawCustomer ? rawCustomer.phone : body.customerPhone;

  const customerId = String(customerIdRaw ?? '').trim();
  const customerName = String(customerNameRaw ?? '').trim();

  if (!customerId || customerId.length > 100) {
    errors.push('Требуется корректный ID клиента (customer.id или customerId, до 100 символов).');
  }
  if (!customerName || customerName.length > 120) {
    errors.push('Требуется корректное имя клиента (customer.name или customerName, до 120 символов).');
  }

  const orderNumberRaw = body.orderNumber ?? body.order_number ?? body.id;
  let orderNumber = '';
  if (orderNumberRaw !== undefined && orderNumberRaw !== null && String(orderNumberRaw).trim() !== '') {
    orderNumber = String(orderNumberRaw).trim().replace(/^#/, '');
    if (orderNumber.length > 64) {
      errors.push('Номер заказа (orderNumber) не должен превышать 64 символов.');
    }
  }

  const idempotencyKey = body.idempotencyKey
    ? String(body.idempotencyKey).trim().slice(0, 128)
    : null;

  if (!Array.isArray(body.items) || body.items.length === 0) {
    errors.push('Список товаров (items) обязателен и должен содержать хотя бы 1 позицию.');
  } else if (body.items.length > 200) {
    errors.push('Слишком много позиций в одном заказе (максимум 200).');
  }

  const normalizedItems = [];
  if (Array.isArray(body.items)) {
    body.items.forEach((item, index) => {
      if (!item || typeof item !== 'object') {
        errors.push(`Позиция #${index + 1} должна быть объектом.`);
        return;
      }

      const name = String(item.name ?? item.productName ?? item.title ?? '').trim();
      if (!name || name.length > 180) {
        errors.push(`Позиция #${index + 1}: требуется название товара (до 180 символов).`);
      }

      const category = item.category !== undefined ? String(item.category).trim() : '';
      const categoryId = item.categoryId !== undefined && item.categoryId !== null
        ? Number(item.categoryId)
        : null;
      if (!category && (!Number.isInteger(categoryId) || categoryId <= 0)) {
        errors.push(`Позиция #${index + 1}: укажите категорию (category или categoryId).`);
      }

      const subcategory = item.subcategory !== undefined && item.subcategory !== null
        ? String(item.subcategory).trim()
        : '';
      const subcategoryId = item.subcategoryId !== undefined && item.subcategoryId !== null
        ? Number(item.subcategoryId)
        : null;

      const quantity = Number(item.quantity ?? 1);
      if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 100000) {
        errors.push(`Позиция #${index + 1}: количество (quantity) должно быть целым положительным числом.`);
      }

      const price = Number(item.price ?? item.unitPrice);
      if (!Number.isFinite(price) || price < 0 || price > 100000000000) {
        errors.push(`Позиция #${index + 1}: цена (price) должна быть неотрицательным числом.`);
      }

      normalizedItems.push({
        name,
        category,
        categoryId: Number.isInteger(categoryId) && categoryId > 0 ? categoryId : null,
        subcategory,
        subcategoryId: Number.isInteger(subcategoryId) && subcategoryId > 0 ? subcategoryId : null,
        quantity,
        unitPrice: Math.round(price),
        sku: item.sku ? String(item.sku).trim().slice(0, 64) : null
      });
    });
  }

  const paymentMethod = String(body.paymentMethod ?? body.payment_method ?? 'Наличные').trim();
  if (!paymentMethod || paymentMethod.length > 60) {
    errors.push('Укажите корректный способ оплаты (paymentMethod, до 60 символов).');
  }

  const paymentStatus = String(body.paymentStatus ?? body.payment_status ?? 'Оплачено').trim();
  if (!paymentStatus || paymentStatus.length > 40) {
    errors.push('Укажите корректный статус оплаты (paymentStatus, до 40 символов).');
  }

  let purchasedAt = new Date();
  if (body.purchasedAt || body.purchased_at) {
    const parsed = new Date(body.purchasedAt || body.purchased_at);
    if (Number.isNaN(parsed.getTime())) {
      errors.push('Некорректный формат даты покупки (purchasedAt). Используйте ISO-8601.');
    } else {
      purchasedAt = parsed;
    }
  }

  const notes = body.notes ? String(body.notes).trim().slice(0, 500) : null;

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    data: {
      orderNumber,
      idempotencyKey,
      customer: {
        id: customerId,
        name: customerName,
        phone: customerPhoneRaw ? String(customerPhoneRaw).trim().slice(0, 32) : null
      },
      items: normalizedItems,
      paymentMethod,
      paymentStatus,
      purchasedAt,
      notes,
      currency: 'UZS'
    }
  };
}

/**
 * Проверяет, является ли URL корректным HTTPS URL для Telegram Webhook.
 * @param {string} urlStr
 */
function validateHttpsWebhookUrl(urlStr) {
  try {
    const parsed = new URL(String(urlStr || '').trim());
    if (parsed.protocol !== 'https:') {
      return { valid: false, reason: 'Webhook URL обязан использовать протокол HTTPS (https://...).' };
    }
    if (!parsed.hostname) {
      return { valid: false, reason: 'Некорректное имя хоста в Webhook URL.' };
    }
    return { valid: true, url: parsed.toString() };
  } catch {
    return { valid: false, reason: 'Некорректный формат Webhook URL.' };
  }
}

module.exports = {
  detectBankCardData,
  validateOrderPayload,
  validateHttpsWebhookUrl
};
