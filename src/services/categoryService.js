const { slugifyCategory } = require('../database/database');

/**
 * Сервис управления категориями и подкатегориями товаров.
 */
class CategoryService {
  /**
   * @param {import('better-sqlite3').Database} db
   */
  constructor(db) {
    this.db = db;
  }

  /**
   * Возвращает все категории с их подкатегориями и статистикой продаж.
   */
  listCategories() {
    const categories = this.db.prepare(`
      SELECT
        c.id,
        c.name,
        c.slug,
        c.is_default,
        c.sort_order,
        c.created_at,
        COALESCE(SUM(CASE WHEN o.payment_status_key != 'cancelled' THEN oi.quantity ELSE 0 END), 0) AS sold_items,
        COALESCE(SUM(CASE WHEN o.payment_status_key != 'cancelled' THEN oi.total_price ELSE 0 END), 0) AS revenue,
        COUNT(DISTINCT CASE WHEN o.payment_status_key != 'cancelled' THEN o.id END) AS orders_count
      FROM categories c
      LEFT JOIN order_items oi ON oi.category_id = c.id
      LEFT JOIN orders o ON o.id = oi.order_id
      GROUP BY c.id
      ORDER BY c.sort_order ASC, c.id ASC
    `).all();

    const subcategories = this.db.prepare(`
      SELECT id, category_id, name, is_default, created_at
      FROM subcategories
      ORDER BY is_default DESC, name ASC
    `).all();

    const subMap = new Map();
    for (const sub of subcategories) {
      if (!subMap.has(sub.category_id)) {
        subMap.set(sub.category_id, []);
      }
      subMap.get(sub.category_id).push({
        id: sub.id,
        categoryId: sub.category_id,
        name: sub.name,
        isDefault: Boolean(sub.is_default),
        createdAt: sub.created_at
      });
    }

    return categories.map((cat) => ({
      id: cat.id,
      name: cat.name,
      slug: cat.slug,
      isDefault: Boolean(cat.is_default),
      sortOrder: cat.sort_order,
      soldItems: cat.sold_items,
      revenue: cat.revenue,
      ordersCount: cat.orders_count,
      subcategories: subMap.get(cat.id) || [],
      createdAt: cat.created_at
    }));
  }

  /**
   * Находит категорию по ID или названию (без учёта регистра).
   */
  findCategory({ categoryId, categoryName }) {
    if (categoryId) {
      const byId = this.db.prepare('SELECT * FROM categories WHERE id = ?').get(categoryId);
      if (byId) return byId;
    }
    if (categoryName) {
      const clean = String(categoryName).trim();
      const all = this.db.prepare('SELECT * FROM categories').all();
      const found = all.find((c) => c.name.toLowerCase() === clean.toLowerCase());
      if (found) return found;
    }
    return null;
  }

  /**
   * Находит или создаёт категорию и подкатегорию для позиции заказа.
   */
  resolveCategoryAndSubcategory({ categoryId, categoryName, subcategoryId, subcategoryName }) {
    const now = new Date().toISOString();
    let category = this.findCategory({ categoryId, categoryName });

    if (!category) {
      if (categoryName && String(categoryName).trim()) {
        const cleanName = String(categoryName).trim().slice(0, 80);
        const baseSlug = slugifyCategory(cleanName);
        let slug = baseSlug;
        const existingSlug = this.db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug);
        if (existingSlug) {
          slug = `${baseSlug}-${Date.now().toString().slice(-4)}`;
        }
        const maxOrder = this.db.prepare('SELECT COALESCE(MAX(sort_order), 18) AS m FROM categories').get().m;
        const result = this.db.prepare(`
          INSERT INTO categories (name, slug, is_default, sort_order, created_at)
          VALUES (?, ?, 0, ?, ?)
        `).run(cleanName, slug, maxOrder + 1, now);
        category = this.db.prepare('SELECT * FROM categories WHERE id = ?').get(result.lastInsertRowid);
      } else {
        category = this.db.prepare("SELECT * FROM categories WHERE name = 'Другое'").get();
      }
    }

    let subcategory = null;
    if (subcategoryId) {
      subcategory = this.db
        .prepare('SELECT * FROM subcategories WHERE id = ? AND category_id = ?')
        .get(subcategoryId, category.id);
    }

    if (!subcategory && subcategoryName && String(subcategoryName).trim()) {
      const cleanSub = String(subcategoryName).trim().slice(0, 80);
      const existingSubs = this.db
        .prepare('SELECT * FROM subcategories WHERE category_id = ?')
        .all(category.id);
      subcategory = existingSubs.find((s) => s.name.toLowerCase() === cleanSub.toLowerCase()) || null;

      if (!subcategory) {
        const subRes = this.db.prepare(`
          INSERT INTO subcategories (category_id, name, is_default, created_at)
          VALUES (?, ?, 0, ?)
        `).run(category.id, cleanSub, now);
        subcategory = this.db.prepare('SELECT * FROM subcategories WHERE id = ?').get(subRes.lastInsertRowid);
      }
    }

    return {
      category,
      subcategory,
      subcategoryName: subcategory ? subcategory.name : (subcategoryName ? String(subcategoryName).trim() : 'Общая')
    };
  }

  /**
   * Создаёт пользовательскую категорию.
   */
  createCategory(name, initialSubcategories = []) {
    const cleanName = String(name || '').trim();
    if (!cleanName || cleanName.length > 80) {
      throw new Error('Название категории обязательно (от 1 до 80 символов).');
    }

    const existing = this.findCategory({ categoryName: cleanName });
    if (existing) {
      throw new Error(`Категория «${existing.name}» уже существует.`);
    }

    const now = new Date().toISOString();
    const baseSlug = slugifyCategory(cleanName);
    const slugExists = this.db.prepare('SELECT id FROM categories WHERE slug = ?').get(baseSlug);
    const slug = slugExists ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;
    const maxOrder = this.db.prepare('SELECT COALESCE(MAX(sort_order), 18) AS m FROM categories').get().m;

    const tx = this.db.transaction(() => {
      const res = this.db.prepare(`
        INSERT INTO categories (name, slug, is_default, sort_order, created_at)
        VALUES (?, ?, 0, ?, ?)
      `).run(cleanName, slug, maxOrder + 1, now);

      const categoryId = res.lastInsertRowid;
      const insertSub = this.db.prepare(`
        INSERT OR IGNORE INTO subcategories (category_id, name, is_default, created_at)
        VALUES (?, ?, 0, ?)
      `);

      for (const sub of initialSubcategories) {
        const cleanSub = String(sub || '').trim();
        if (cleanSub) {
          insertSub.run(categoryId, cleanSub.slice(0, 80), now);
        }
      }

      return categoryId;
    });

    const newId = tx();
    return this.listCategories().find((c) => c.id === Number(newId));
  }

  /**
   * Обновляет название категории.
   */
  updateCategory(id, name) {
    const cat = this.db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!cat) {
      throw new Error('Категория не найдена.');
    }
    const cleanName = String(name || '').trim();
    if (!cleanName || cleanName.length > 80) {
      throw new Error('Название категории должно быть от 1 до 80 символов.');
    }

    const dup = this.findCategory({ categoryName: cleanName });
    if (dup && dup.id !== cat.id) {
      throw new Error(`Категория «${cleanName}» уже существует.`);
    }

    this.db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(cleanName, cat.id);
    return this.listCategories().find((c) => c.id === cat.id);
  }

  /**
   * Удаляет пользовательскую категорию (если в ней нет заказов).
   */
  deleteCategory(id) {
    const cat = this.db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!cat) {
      throw new Error('Категория не найдена.');
    }
    if (cat.is_default) {
      throw new Error('Базовую категорию нельзя удалить.');
    }
    const used = this.db.prepare('SELECT COUNT(*) AS cnt FROM order_items WHERE category_id = ?').get(id).cnt;
    if (used > 0) {
      throw new Error('Нельзя удалить категорию, в которой уже есть заказы.');
    }
    this.db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    return { deleted: true, id: Number(id) };
  }

  /**
   * Добавляет подкатегорию к категории.
   */
  createSubcategory(categoryId, name) {
    const category = this.db.prepare('SELECT * FROM categories WHERE id = ?').get(categoryId);
    if (!category) {
      throw new Error('Родительская категория не найдена.');
    }

    const cleanName = String(name || '').trim();
    if (!cleanName || cleanName.length > 80) {
      throw new Error('Название подкатегории обязательно (от 1 до 80 символов).');
    }

    const existing = this.db
      .prepare('SELECT * FROM subcategories WHERE category_id = ?')
      .all(category.id)
      .find((s) => s.name.toLowerCase() === cleanName.toLowerCase());

    if (existing) {
      throw new Error(`Подкатегория «${existing.name}» уже существует в этой категории.`);
    }

    const now = new Date().toISOString();
    const res = this.db.prepare(`
      INSERT INTO subcategories (category_id, name, is_default, created_at)
      VALUES (?, ?, 0, ?)
    `).run(category.id, cleanName, now);

    return {
      id: Number(res.lastInsertRowid),
      categoryId: category.id,
      name: cleanName,
      isDefault: false,
      createdAt: now
    };
  }

  /**
   * Удаляет подкатегорию.
   */
  deleteSubcategory(subcategoryId) {
    const sub = this.db.prepare('SELECT * FROM subcategories WHERE id = ?').get(subcategoryId);
    if (!sub) {
      throw new Error('Подкатегория не найдена.');
    }
    this.db.prepare('DELETE FROM subcategories WHERE id = ?').run(subcategoryId);
    return { deleted: true, id: Number(subcategoryId) };
  }
}

module.exports = CategoryService;
