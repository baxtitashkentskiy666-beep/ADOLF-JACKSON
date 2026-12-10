const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

/**
 * 18 основных категорий магазина и базовые подкатегории.
 */
const DEFAULT_CATEGORIES = [
  { name: 'Мебель', subcategories: ['Мягкая мебель', 'Корпусная мебель', 'Кухонная мебель', 'Офисная мебель'] },
  { name: 'Одежда', subcategories: ['Мужская одежда', 'Женская одежда', 'Верхняя одежда', 'Повседневная одежда'] },
  { name: 'Обувь', subcategories: ['Кроссовки', 'Классическая обувь', 'Зимняя обувь', 'Летняя обувь'] },
  { name: 'Электроника', subcategories: ['Телевизоры', 'Смартфоны', 'Ноутбуки и ПК', 'Аудиотехника'] },
  { name: 'Бытовая техника', subcategories: ['Холодильники', 'Стиральные машины', 'Кухонная техника', 'Климатическая техника'] },
  { name: 'Продукты питания', subcategories: ['Напитки', 'Бакалея', 'Сладости', 'Свежие продукты'] },
  { name: 'Косметика и парфюмерия', subcategories: ['Уход за кожей', 'Декоративная косметика', 'Парфюмерия', 'Уход за волосами'] },
  { name: 'Спорт и отдых', subcategories: ['Тренажёры', 'Спортивный инвентарь', 'Туризм и кемпинг', 'Велоспорт'] },
  { name: 'Автотовары', subcategories: ['Автоаксессуары', 'Автохимия', 'Шины и диски', 'Автоэлектроника'] },
  { name: 'Товары для дома', subcategories: ['Текстиль', 'Посуда', 'Освещение', 'Хранение и порядок'] },
  { name: 'Детские товары', subcategories: ['Коляски и автокресла', 'Детская одежда', 'Уход за малышом', 'Питание'] },
  { name: 'Игрушки', subcategories: ['Конструкторы', 'Развивающие игрушки', 'Мягкие игрушки', 'Настольные игры'] },
  { name: 'Книги и канцелярия', subcategories: ['Художественная литература', 'Учебники', 'Офисная канцелярия', 'Школьные принадлежности'] },
  { name: 'Строительные материалы', subcategories: ['Инструменты', 'Отделочные материалы', 'Электрика', 'Сантехника'] },
  { name: 'Ювелирные изделия', subcategories: ['Кольца', 'Серьги', 'Браслеты и цепочки', 'Часы'] },
  { name: 'Аксессуары', subcategories: ['Сумки и рюкзаки', 'Ремни и кошельки', 'Очки', 'Головные уборы'] },
  { name: 'Товары для животных', subcategories: ['Корм для животных', 'Игрушки для питомцев', 'Уход и гигиена', 'Аксессуары для питомцев'] },
  { name: 'Другое', subcategories: ['Разное', 'Подарки', 'Услуги'] }
];

function slugifyCategory(name) {
  const map = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z',
    и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
    с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
    ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'
  };
  return String(name || '')
    .toLowerCase()
    .split('')
    .map((ch) => (map[ch] !== undefined ? map[ch] : ch))
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `cat-${Date.now()}`;
}

/**
 * Создаёт подключение к SQLite, инициализирует таблицы и начальные категории.
 * @param {string} [customDbPath]
 * @returns {import('better-sqlite3').Database}
 */
function createDatabase(customDbPath) {
  const railwayDataDir = process.env.RAILWAY_VOLUME_MOUNT_PATH;
  const defaultDbPath = railwayDataDir
    ? path.join(railwayDataDir, 'sales.db')
    : path.join(process.cwd(), 'data', 'sales.db');
  const dbPath = customDbPath || process.env.DB_PATH || defaultDbPath;
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      is_default INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subcategories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(category_id, name),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      external_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      phone TEXT,
      total_orders INTEGER NOT NULL DEFAULT 0,
      total_spent INTEGER NOT NULL DEFAULT 0,
      first_purchase_at TEXT,
      last_purchase_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category_id INTEGER NOT NULL,
      subcategory_id INTEGER,
      price INTEGER NOT NULL DEFAULT 0,
      sku TEXT,
      total_sold INTEGER NOT NULL DEFAULT 0,
      total_revenue INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(name, category_id),
      FOREIGN KEY (category_id) REFERENCES categories(id),
      FOREIGN KEY (subcategory_id) REFERENCES subcategories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      idempotency_key TEXT UNIQUE,
      customer_id INTEGER NOT NULL,
      customer_external_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      total_amount INTEGER NOT NULL,
      total_items INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'UZS',
      payment_method TEXT NOT NULL,
      payment_status TEXT NOT NULL,
      payment_status_key TEXT NOT NULL DEFAULT 'paid',
      purchased_at TEXT NOT NULL,
      purchase_date TEXT NOT NULL,
      purchase_date_display TEXT NOT NULL,
      purchase_time_display TEXT NOT NULL,
      telegram_notified INTEGER NOT NULL DEFAULT 0,
      telegram_message_id INTEGER,
      notification_status TEXT NOT NULL DEFAULT 'pending',
      notification_error TEXT,
      notified_at TEXT,
      notes TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER,
      product_name TEXT NOT NULL,
      category_id INTEGER NOT NULL,
      category_name TEXT NOT NULL,
      subcategory_id INTEGER,
      subcategory_name TEXT NOT NULL DEFAULT 'Общая',
      unit_price INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      total_price INTEGER NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
      FOREIGN KEY (category_id) REFERENCES categories(id),
      FOREIGN KEY (subcategory_id) REFERENCES subcategories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS processed_webhook_updates (
      update_id INTEGER PRIMARY KEY,
      update_type TEXT,
      chat_id TEXT,
      received_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orders_purchase_date ON orders(purchase_date);
    CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id);
    CREATE INDEX IF NOT EXISTS idx_orders_purchased_at ON orders(purchased_at);
    CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
    CREATE INDEX IF NOT EXISTS idx_order_items_category_id ON order_items(category_id);
    CREATE INDEX IF NOT EXISTS idx_products_category_id ON products(category_id);
  `);

  seedInitialData(db);
  return db;
}

function seedInitialData(db) {
  const now = new Date().toISOString();
  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO categories (name, slug, is_default, sort_order, created_at)
    VALUES (?, ?, 1, ?, ?)
  `);
  const getCatByName = db.prepare('SELECT id FROM categories WHERE name = ?');
  const insertSub = db.prepare(`
    INSERT OR IGNORE INTO subcategories (category_id, name, is_default, created_at)
    VALUES (?, ?, 1, ?)
  `);
  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO settings (key, value, updated_at)
    VALUES (?, ?, ?)
  `);

  const tx = db.transaction(() => {
    DEFAULT_CATEGORIES.forEach((cat, idx) => {
      insertCat.run(cat.name, slugifyCategory(cat.name), idx + 1, now);
      const row = getCatByName.get(cat.name);
      if (row) {
        for (const subName of cat.subcategories) {
          insertSub.run(row.id, subName, now);
        }
      }
    });

    insertSetting.run('store_name', process.env.STORE_NAME || 'Мой Магазин', now);
    insertSetting.run('currency', process.env.CURRENCY || 'UZS', now);
    insertSetting.run('timezone', process.env.TZ || 'Asia/Tashkent', now);
    insertSetting.run('notifications_enabled', 'true', now);
  });

  tx();
}

module.exports = {
  DEFAULT_CATEGORIES,
  slugifyCategory,
  createDatabase
};
