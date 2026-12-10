/**
 * Утилиты форматирования чисел, валюты (UZS), дат, времени и безопасного HTML для Telegram.
 */

const DEFAULT_TIMEZONE = process.env.TZ || 'Asia/Tashkent';

/**
 * Форматирует сумму в UZS с разделителями тысяч пробелами: 5 500 000 сум
 * @param {number} amount
 * @returns {string}
 */
function formatUZS(amount) {
  const num = Math.round(Number(amount) || 0);
  const sign = num < 0 ? '-' : '';
  const formatted = Math.abs(num)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${formatted} сум`;
}

/**
 * Экранирует HTML-спецсимволы для Telegram parse_mode: 'HTML'.
 * @param {unknown} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Возвращает компоненты даты/времени в заданной таймзоне.
 * @param {Date|string|number} [input]
 * @param {string} [timeZone]
 */
function getZonedDateParts(input = new Date(), timeZone = DEFAULT_TIMEZONE) {
  const date = input instanceof Date ? input : new Date(input);
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;

  let parts;
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    parts = formatter.formatToParts(safeDate);
  } catch {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    parts = formatter.formatToParts(safeDate);
  }

  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }

  const hour = map.hour === '24' ? '00' : map.hour;
  const isoDate = `${map.year}-${map.month}-${map.day}`;
  const displayDate = `${map.day}.${map.month}.${map.year}`;
  const displayTime = `${hour}:${map.minute}`;
  const fullTime = `${hour}:${map.minute}:${map.second}`;

  return {
    isoUtc: safeDate.toISOString(),
    isoDate,
    yearMonth: `${map.year}-${map.month}`,
    displayDate,
    displayTime,
    fullTime
  };
}

/**
 * Возвращает ISO-дату (YYYY-MM-DD) со сдвигом на N дней от текущей в таймзоне.
 * @param {number} daysOffset
 * @param {string} [timeZone]
 */
function getOffsetIsoDate(daysOffset = 0, timeZone = DEFAULT_TIMEZONE) {
  const now = new Date();
  const shifted = new Date(now.getTime() + daysOffset * 86400000);
  return getZonedDateParts(shifted, timeZone).isoDate;
}

/**
 * Нормализует отображение статуса оплаты на русском языке.
 * @param {string} status
 */
function formatPaymentStatusLabel(status) {
  const normalized = String(status || '').trim().toLowerCase();
  switch (normalized) {
    case 'paid':
    case 'оплачено':
    case 'success':
      return { key: 'paid', label: 'Оплачено', emoji: '✅' };
    case 'pending':
    case 'ожидает':
    case 'ожидает оплаты':
    case 'unpaid':
      return { key: 'pending', label: 'Ожидает оплаты', emoji: '⏳' };
    case 'cancelled':
    case 'canceled':
    case 'отменено':
    case 'отменён':
      return { key: 'cancelled', label: 'Отменено', emoji: '❌' };
    case 'refunded':
    case 'возврат':
      return { key: 'refunded', label: 'Возврат', emoji: '↩️' };
    default:
      return { key: normalized || 'paid', label: String(status || 'Оплачено'), emoji: '✅' };
  }
}

module.exports = {
  DEFAULT_TIMEZONE,
  formatUZS,
  escapeHtml,
  getZonedDateParts,
  getOffsetIsoDate,
  formatPaymentStatusLabel
};
