(() => {
  const state = {
    section: 'dashboard',
    categories: [],
    stats: null,
    orders: [],
    customers: [],
    products: [],
    settings: null
  };

  const SECTION_TITLES = {
    dashboard: 'Панель управления',
    orders: 'Заказы',
    customers: 'Клиенты',
    categories: 'Категории товаров',
    products: 'Товары',
    stats: 'Статистика продаж',
    settings: 'Настройки'
  };

  function formatUZS(amount) {
    const num = Math.round(Number(amount) || 0);
    const sign = num < 0 ? '-' : '';
    return `${sign}${Math.abs(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} сум`;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function statusBadge(statusKey, label) {
    if (statusKey === 'paid') return `<span class="badge badge-success">✅ ${escapeHtml(label)}</span>`;
    if (statusKey === 'pending') return `<span class="badge badge-warning">⏳ ${escapeHtml(label)}</span>`;
    if (statusKey === 'cancelled') return `<span class="badge badge-danger">❌ ${escapeHtml(label)}</span>`;
    return `<span class="badge badge-muted">${escapeHtml(label)}</span>`;
  }

  function notificationBadge(order) {
    if (order.telegramNotified) {
      return '<span class="badge badge-success">Отправлено</span>';
    }
    if (order.notificationStatus === 'skipped') {
      return '<span class="badge badge-muted">Отключено</span>';
    }
    return `<span class="badge badge-warning" title="${escapeHtml(order.notificationError || '')}">Не доставлено</span>`;
  }

  function toast(message, isError = false) {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${isError ? 'toast-error' : ''}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      showLogin();
      throw new Error(data.error || 'Требуется авторизация');
    }
    if (!res.ok || data.ok === false) {
      throw new Error(data.details ? data.details.join(' ') : (data.error || `Ошибка ${res.status}`));
    }
    return data;
  }

  function showLogin() {
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('login-screen').classList.remove('hidden');
  }

  function showApp() {
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
  }

  async function checkAuthAndBoot() {
    try {
      await api('/api/auth/me');
      showApp();
      await loadAllData();
    } catch {
      showLogin();
    }
  }

  async function loadAllData() {
    await Promise.all([
      loadHealth(),
      loadCategories(),
      loadStats(),
      loadOrders(),
      loadCustomers(),
      loadProducts(),
      loadSettings()
    ]);
    renderCurrentSection();
  }

  async function loadHealth() {
    try {
      const res = await fetch('/health');
      const data = await res.json();
      const pill = document.getElementById('server-health-pill');
      if (data.ok) {
        pill.innerHTML = '<span class="dot dot-ok"></span><span>Webhook активен</span>';
      } else {
        pill.innerHTML = '<span class="dot dot-err"></span><span>Ошибка сервера</span>';
      }
    } catch {
      document.getElementById('server-health-pill').innerHTML = '<span class="dot dot-err"></span><span>Нет связи</span>';
    }
  }

  async function loadCategories() {
    const data = await api('/api/categories');
    state.categories = data.categories || [];
    populateCategorySelects();
  }

  async function loadStats() {
    state.stats = await api('/api/stats?days=14');
  }

  async function loadOrders() {
    const search = document.getElementById('orders-search')?.value || '';
    const status = document.getElementById('orders-status-filter')?.value || '';
    const categoryId = document.getElementById('orders-category-filter')?.value || '';
    const params = new URLSearchParams({ limit: '100' });
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (categoryId) params.set('categoryId', categoryId);
    const data = await api(`/api/orders?${params.toString()}`);
    state.orders = data.orders || [];
  }

  async function loadCustomers() {
    const search = document.getElementById('customers-search')?.value || '';
    const params = new URLSearchParams({ limit: '200' });
    if (search) params.set('search', search);
    const data = await api(`/api/customers?${params.toString()}`);
    state.customers = data.customers || [];
  }

  async function loadProducts() {
    const search = document.getElementById('products-search')?.value || '';
    const categoryId = document.getElementById('products-category-filter')?.value || '';
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (categoryId) params.set('categoryId', categoryId);
    const data = await api(`/api/products?${params.toString()}`);
    state.products = data.products || [];
  }

  async function loadSettings() {
    state.settings = await api('/api/settings');
    const storeName = state.settings.settings?.storeName || 'Мой Магазин';
    document.getElementById('sidebar-store-name').textContent = storeName;
  }

  function populateCategorySelects() {
    const opts = state.categories
      .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
      .join('');
    const withAll = `<option value="">Все категории</option>${opts}`;

    const ordersFilter = document.getElementById('orders-category-filter');
    const prodFilter = document.getElementById('products-category-filter');
    const prodSelect = document.getElementById('prod-category');

    const prevOrders = ordersFilter.value;
    const prevProdFilter = prodFilter.value;
    ordersFilter.innerHTML = withAll;
    prodFilter.innerHTML = withAll;
    ordersFilter.value = prevOrders;
    prodFilter.value = prevProdFilter;
    prodSelect.innerHTML = opts;
  }

  function switchSection(section) {
    state.section = section;
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.section === section);
    });
    document.querySelectorAll('.page-section').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `section-${section}`);
    });
    document.getElementById('page-title').textContent = SECTION_TITLES[section] || 'Панель';
    document.getElementById('sidebar').classList.remove('open');
    renderCurrentSection();
  }

  function renderCurrentSection() {
    renderDashboard();
    renderOrders();
    renderCustomers();
    renderCategories();
    renderProducts();
    renderStatsPage();
    renderSettingsPage();
  }

  function renderDashboard() {
    if (!state.stats) return;
    const { overview, periods, popularCategories, dailySeries } = state.stats;

    document.getElementById('kpi-revenue').textContent = formatUZS(overview.totalRevenue);
    document.getElementById('kpi-paid-sub').textContent = `Оплачено: ${formatUZS(overview.paidRevenue)}`;
    document.getElementById('kpi-orders').textContent = overview.totalOrders;
    document.getElementById('kpi-today-sub').textContent = `Сегодня: ${periods.today.ordersCount} зак.`;
    document.getElementById('kpi-items').textContent = `${overview.totalItemsSold} шт.`;
    document.getElementById('kpi-avg-sub').textContent = `Средний чек: ${formatUZS(overview.averageOrderValue)}`;
    document.getElementById('kpi-customers').textContent = overview.totalCustomers;
    document.getElementById('kpi-month-sub').textContent = `За месяц: ${formatUZS(periods.month.revenue)}`;

    const catWrap = document.getElementById('dashboard-popular-categories');
    if (!popularCategories || popularCategories.length === 0) {
      catWrap.innerHTML = '<div class="kpi-sub">Продаж по категориям пока нет.</div>';
    } else {
      const maxRev = Math.max(...popularCategories.map((c) => c.revenue), 1);
      catWrap.innerHTML = popularCategories.slice(0, 6).map((cat) => {
        const pct = Math.max(4, Math.round((cat.revenue / maxRev) * 100));
        return `
          <div>
            <div class="progress-item-head">
              <strong>${escapeHtml(cat.categoryName)}</strong>
              <span>${formatUZS(cat.revenue)} (${cat.itemsSold} шт.)</span>
            </div>
            <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
          </div>
        `;
      }).join('');
    }

    const recentBody = document.getElementById('dashboard-recent-orders');
    const recent = state.orders.slice(0, 8);
    if (recent.length === 0) {
      recentBody.innerHTML = '<tr><td colspan="8">Заказов пока нет.</td></tr>';
    } else {
      recentBody.innerHTML = recent.map((ord) => {
        const itemsSummary = ord.items.map((i) => `${i.name} ×${i.quantity}`).join(', ');
        return `
          <tr class="clickable-row" data-order-id="${ord.id}">
            <td><strong>#${escapeHtml(ord.orderNumber)}</strong></td>
            <td>${escapeHtml(ord.customer.name)} <span class="kpi-sub">(${escapeHtml(ord.customer.id)})</span></td>
            <td>${escapeHtml(itemsSummary)}</td>
            <td><strong>${formatUZS(ord.totalAmount)}</strong></td>
            <td>${escapeHtml(ord.paymentMethod)}</td>
            <td>${statusBadge(ord.paymentStatusKey, ord.paymentStatus)}</td>
            <td>${ord.purchaseDateDisplay} ${ord.purchaseTimeDisplay}</td>
            <td>${notificationBadge(ord)}</td>
          </tr>
        `;
      }).join('');
    }

    drawSalesChart(dailySeries || []);
  }

  function drawSalesChart(series) {
    const canvas = document.getElementById('sales-chart');
    if (!canvas) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    const width = Math.max(rect.width || 600, 300);
    const height = 240;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const pad = { top: 20, right: 16, bottom: 32, left: 64 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const maxVal = Math.max(...series.map((s) => s.revenue), 100000);

    // Сетка
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#64748b';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'right';

    for (let i = 0; i <= 4; i += 1) {
      const y = pad.top + (plotH * i) / 4;
      const val = Math.round(maxVal * (1 - i / 4));
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();

      const shortVal = val >= 1000000
        ? `${(val / 1000000).toFixed(1)}M`
        : (val >= 1000 ? `${Math.round(val / 1000)}K` : String(val));
      ctx.fillText(shortVal, pad.left - 8, y + 4);
    }

    const barGap = 8;
    const barW = Math.max(8, (plotW - barGap * (series.length - 1)) / Math.max(series.length, 1));
    const barsMeta = [];

    series.forEach((point, idx) => {
      const x = pad.left + idx * (barW + barGap);
      const barH = (point.revenue / maxVal) * plotH;
      const y = pad.top + plotH - barH;

      const grad = ctx.createLinearGradient(0, y, 0, pad.top + plotH);
      grad.addColorStop(0, '#2563eb');
      grad.addColorStop(1, '#38bdf8');
      ctx.fillStyle = point.revenue > 0 ? grad : '#e2e8f0';

      const drawH = Math.max(barH, point.revenue > 0 ? 4 : 2);
      const drawY = pad.top + plotH - drawH;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, drawY, barW, drawH, [5, 5, 0, 0]) : ctx.rect(x, drawY, barW, drawH);
      ctx.fill();

      if (series.length <= 15 || idx % 2 === 0) {
        ctx.fillStyle = '#64748b';
        ctx.textAlign = 'center';
        ctx.fillText(point.label, x + barW / 2, height - 10);
      }

      barsMeta.push({ x, y: pad.top, w: barW, h: plotH, point });
    });

    const tooltip = document.getElementById('chart-tooltip');
    canvas.onmousemove = (ev) => {
      const box = canvas.getBoundingClientRect();
      const mx = ev.clientX - box.left;
      const hit = barsMeta.find((b) => mx >= b.x - 4 && mx <= b.x + b.w + 4);
      if (!hit) {
        tooltip.classList.add('hidden');
        return;
      }
      tooltip.innerHTML = `<strong>${hit.point.date}</strong><br/>Выручка: ${formatUZS(hit.point.revenue)}<br/>Заказов: ${hit.point.ordersCount}`;
      tooltip.style.left = `${Math.min(mx + 12, box.width - 170)}px`;
      tooltip.style.top = '10px';
      tooltip.classList.remove('hidden');
    };
    canvas.onmouseleave = () => tooltip.classList.add('hidden');
  }

  function renderOrders() {
    const tbody = document.getElementById('orders-table-body');
    if (state.orders.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9">Заказы не найдены.</td></tr>';
      return;
    }
    tbody.innerHTML = state.orders.map((ord) => {
      const cats = [...new Set(ord.items.map((i) => i.category))].join(', ');
      return `
        <tr class="clickable-row" data-order-id="${ord.id}">
          <td><strong>#${escapeHtml(ord.orderNumber)}</strong></td>
          <td>${escapeHtml(ord.customer.name)}<br/><span class="kpi-sub">ID: ${escapeHtml(ord.customer.id)}</span></td>
          <td>${escapeHtml(cats)}</td>
          <td>${ord.totalItems} шт.</td>
          <td><strong>${formatUZS(ord.totalAmount)}</strong></td>
          <td>${escapeHtml(ord.paymentMethod)}</td>
          <td>${statusBadge(ord.paymentStatusKey, ord.paymentStatus)}</td>
          <td>${ord.purchaseDateDisplay} ${ord.purchaseTimeDisplay}</td>
          <td>${notificationBadge(ord)}</td>
        </tr>
      `;
    }).join('');
  }

  function renderCustomers() {
    const tbody = document.getElementById('customers-table-body');
    if (state.customers.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7">Клиенты не найдены.</td></tr>';
      return;
    }
    tbody.innerHTML = state.customers.map((c) => {
      const lastDate = c.lastPurchaseAt ? new Date(c.lastPurchaseAt).toLocaleString('ru-RU') : '—';
      return `
        <tr class="clickable-row" data-customer-id="${escapeHtml(c.id)}">
          <td><code>${escapeHtml(c.id)}</code></td>
          <td><strong>${escapeHtml(c.name)}</strong></td>
          <td>${c.totalOrders}</td>
          <td>${c.totalItems} шт.</td>
          <td>${escapeHtml(c.categories.join(', ') || '—')}</td>
          <td><strong>${formatUZS(c.totalSpent)}</strong></td>
          <td>${escapeHtml(lastDate)}</td>
        </tr>
      `;
    }).join('');
  }

  function renderCategories() {
    const grid = document.getElementById('categories-grid');
    grid.innerHTML = state.categories.map((cat) => {
      const subsHtml = cat.subcategories.map((sub) => `
        <span class="chip">
          ${escapeHtml(sub.name)}
          <button class="chip-del" title="Удалить подкатегорию" data-del-sub="${sub.id}">✕</button>
        </span>
      `).join('');

      return `
        <div class="category-card">
          <div class="category-head">
            <div>
              <h4>${escapeHtml(cat.name)}</h4>
              <div class="kpi-sub">${cat.soldItems} шт. • ${formatUZS(cat.revenue)}</div>
            </div>
            ${cat.isDefault
              ? '<span class="badge badge-muted">Базовая</span>'
              : `<button class="btn btn-danger btn-sm" data-del-cat="${cat.id}">Удалить</button>`}
          </div>
          <div class="chips">${subsHtml || '<span class="kpi-sub">Нет подкатегорий</span>'}</div>
          <form class="sub-add-form" data-add-sub-cat="${cat.id}">
            <input type="text" class="input" placeholder="Новая подкатегория..." required />
            <button type="submit" class="btn btn-secondary btn-sm">+</button>
          </form>
        </div>
      `;
    }).join('');
  }

  function renderProducts() {
    const tbody = document.getElementById('products-table-body');
    if (state.products.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6">Товаров пока нет.</td></tr>';
      return;
    }
    tbody.innerHTML = state.products.map((p) => `
      <tr>
        <td><strong>${escapeHtml(p.name)}</strong></td>
        <td>${escapeHtml(p.categoryName)}</td>
        <td>${escapeHtml(p.subcategoryName)}</td>
        <td>${formatUZS(p.price)}</td>
        <td>${p.totalSold} шт.</td>
        <td><strong>${formatUZS(p.totalRevenue)}</strong></td>
      </tr>
    `).join('');
  }

  function renderStatsPage() {
    if (!state.stats) return;
    const { periods, overview, popularCategories, topProducts, paymentMethods } = state.stats;

    document.getElementById('stat-today-rev').textContent = formatUZS(periods.today.revenue);
    document.getElementById('stat-today-ord').textContent = `${periods.today.ordersCount} зак. • ${periods.today.itemsSold} шт.`;
    document.getElementById('stat-week-rev').textContent = formatUZS(periods.week.revenue);
    document.getElementById('stat-week-ord').textContent = `${periods.week.ordersCount} зак. • ${periods.week.itemsSold} шт.`;
    document.getElementById('stat-month-rev').textContent = formatUZS(periods.month.revenue);
    document.getElementById('stat-month-ord').textContent = `${periods.month.ordersCount} зак. • ${periods.month.itemsSold} шт.`;
    document.getElementById('stat-all-rev').textContent = formatUZS(overview.totalRevenue);
    document.getElementById('stat-all-ord').textContent = `${overview.totalOrders} зак. • ${overview.totalItemsSold} шт.`;

    const catBody = document.getElementById('stats-categories-body');
    catBody.innerHTML = popularCategories.length
      ? popularCategories.map((c) => `
          <tr>
            <td><strong>${escapeHtml(c.categoryName)}</strong></td>
            <td>${c.ordersCount}</td>
            <td>${c.itemsSold} шт.</td>
            <td><strong>${formatUZS(c.revenue)}</strong></td>
          </tr>
        `).join('')
      : '<tr><td colspan="4">Нет данных</td></tr>';

    const prodBody = document.getElementById('stats-top-products-body');
    prodBody.innerHTML = topProducts.length
      ? topProducts.map((p) => `
          <tr>
            <td><strong>${escapeHtml(p.productName)}</strong><br/><span class="kpi-sub">${escapeHtml(p.subcategoryName)}</span></td>
            <td>${escapeHtml(p.categoryName)}</td>
            <td>${p.totalQuantity} шт.</td>
            <td><strong>${formatUZS(p.totalRevenue)}</strong></td>
          </tr>
        `).join('')
      : '<tr><td colspan="4">Нет данных</td></tr>';

    const payWrap = document.getElementById('stats-payment-methods');
    payWrap.innerHTML = paymentMethods.length
      ? paymentMethods.map((pm) => `
          <div class="payment-card">
            <div class="kpi-label">${escapeHtml(pm.method)}</div>
            <div class="kpi-value" style="font-size:18px;">${formatUZS(pm.revenue)}</div>
            <div class="kpi-sub">${pm.ordersCount} заказов</div>
          </div>
        `).join('')
      : '<div class="kpi-sub">Нет данных по оплатам.</div>';
  }

  function renderSettingsPage() {
    if (!state.settings) return;
    const { settings, security } = state.settings;
    document.getElementById('set-store-name').value = settings.storeName || '';
    document.getElementById('set-timezone').value = settings.timezone || 'Asia/Tashkent';
    document.getElementById('set-notifications').checked = Boolean(settings.notificationsEnabled);

    if (security.webhookUrl && !document.getElementById('webhook-url-input').value) {
      document.getElementById('webhook-url-input').value = security.webhookUrl;
    }

    const secRows = [
      ['Токен Telegram Bot', security.botTokenConfigured ? '<span class="badge badge-success">Настроен в .env</span>' : '<span class="badge badge-danger">Не задан</span>'],
      ['ID владельца (TELEGRAM_OWNER_ID)', security.ownerId ? `<code>${escapeHtml(security.ownerId)}</code>` : '<span class="badge badge-danger">Не задан</span>'],
      ['Секрет Webhook', security.webhookSecretConfigured ? '<span class="badge badge-success">Защищён</span>' : '<span class="badge badge-warning">Не задан</span>'],
      ['Секрет API магазина', security.apiSecretConfigured ? '<span class="badge badge-success">Защищён</span>' : '<span class="badge badge-warning">Не задан</span>'],
      ['HTTPS режим', security.httpsMode ? '<span class="badge badge-success">Включён</span>' : '<span class="badge badge-muted">Reverse Proxy / HTTP</span>']
    ];

    document.getElementById('security-status-list').innerHTML = secRows.map(([k, v]) => `
      <div class="status-row">
        <span>${k}</span>
        <span>${v}</span>
      </div>
    `).join('');
  }

  async function openOrderModal(orderId) {
    try {
      const data = await api(`/api/orders/${orderId}`);
      const ord = data.order;
      document.getElementById('order-modal-title').textContent = `Заказ #${ord.orderNumber}`;
      document.getElementById('order-modal-body').innerHTML = `
        <div class="grid-2 mb-16">
          <div>
            <div class="kpi-sub">Клиент</div>
            <strong>${escapeHtml(ord.customer.name)}</strong> (ID: <code>${escapeHtml(ord.customer.id)}</code>)
          </div>
          <div>
            <div class="kpi-sub">Дата и время покупки</div>
            <strong>${ord.purchaseDateDisplay} ${ord.purchaseTimeDisplay}</strong>
          </div>
          <div>
            <div class="kpi-sub">Способ оплаты</div>
            <strong>${escapeHtml(ord.paymentMethod)}</strong>
          </div>
          <div>
            <div class="kpi-sub">Telegram-уведомление</div>
            ${notificationBadge(ord)}
            ${ord.notificationError ? `<div class="kpi-sub">${escapeHtml(ord.notificationError)}</div>` : ''}
          </div>
        </div>

        <div class="table-responsive mb-16">
          <table class="data-table">
            <thead>
              <tr>
                <th>Товар</th>
                <th>Категория</th>
                <th>Подкатегория</th>
                <th>Цена</th>
                <th>Кол-во</th>
                <th>Сумма</th>
              </tr>
            </thead>
            <tbody>
              ${ord.items.map((item) => `
                <tr>
                  <td><strong>${escapeHtml(item.name)}</strong></td>
                  <td>${escapeHtml(item.category)}</td>
                  <td>${escapeHtml(item.subcategory)}</td>
                  <td>${formatUZS(item.unitPrice)}</td>
                  <td>${item.quantity}</td>
                  <td><strong>${formatUZS(item.totalPrice)}</strong></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <div class="status-row mb-16">
          <strong>Общая стоимость заказа:</strong>
          <strong style="font-size:18px;">${formatUZS(ord.totalAmount)}</strong>
        </div>

        <div class="inline-form">
          <select id="modal-order-status" class="input">
            <option value="Оплачено" ${ord.paymentStatusKey === 'paid' ? 'selected' : ''}>Оплачено</option>
            <option value="Ожидает оплаты" ${ord.paymentStatusKey === 'pending' ? 'selected' : ''}>Ожидает оплаты</option>
            <option value="Отменено" ${ord.paymentStatusKey === 'cancelled' ? 'selected' : ''}>Отменено</option>
            <option value="Возврат" ${ord.paymentStatusKey === 'refunded' ? 'selected' : ''}>Возврат</option>
          </select>
          <button id="save-order-status-btn" class="btn btn-primary" data-order-id="${ord.id}">Обновить статус</button>
        </div>
      `;

      document.getElementById('save-order-status-btn').onclick = async () => {
        const newStatus = document.getElementById('modal-order-status').value;
        await api(`/api/orders/${ord.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ paymentStatus: newStatus })
        });
        toast('Статус заказа обновлён');
        closeModal('order-modal');
        await loadAllData();
      };

      openModal('order-modal');
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function openCustomerModal(customerId) {
    try {
      const data = await api(`/api/customers/${encodeURIComponent(customerId)}`);
      const { customer, categories, orders } = data;
      document.getElementById('customer-modal-title').textContent = `Клиент: ${customer.name} (ID: ${customer.id})`;
      document.getElementById('customer-modal-body').innerHTML = `
        <div class="kpi-grid" style="grid-template-columns: repeat(3, minmax(0, 1fr));">
          <div class="kpi-card">
            <div class="kpi-label">Всего заказов</div>
            <div class="kpi-value" style="font-size:20px;">${customer.totalOrders}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Общая сумма</div>
            <div class="kpi-value" style="font-size:20px;">${formatUZS(customer.totalSpent)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Категорий</div>
            <div class="kpi-value" style="font-size:20px;">${categories.length}</div>
          </div>
        </div>

        <h4 style="margin: 0 0 8px;">Категории покупок</h4>
        <div class="chips mb-16">
          ${categories.map((c) => `<span class="chip">${escapeHtml(c.categoryName)}: ${formatUZS(c.totalSpent)}</span>`).join('') || '<span class="kpi-sub">Нет покупок</span>'}
        </div>

        <h4 style="margin: 0 0 8px;">История заказов</h4>
        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>Заказ</th>
                <th>Товары</th>
                <th>Оплата</th>
                <th>Итого</th>
                <th>Дата и время</th>
              </tr>
            </thead>
            <tbody>
              ${orders.map((ord) => `
                <tr>
                  <td><strong>#${escapeHtml(ord.orderNumber)}</strong></td>
                  <td>${ord.items.map((i) => `${escapeHtml(i.name)} (${escapeHtml(i.category)} / ${escapeHtml(i.subcategory)}) ×${i.quantity}`).join('<br/>')}</td>
                  <td>${escapeHtml(ord.paymentMethod)}<br/>${statusBadge(ord.paymentStatusKey, ord.paymentStatus)}</td>
                  <td><strong>${formatUZS(ord.totalAmount)}</strong></td>
                  <td>${ord.purchaseDateDisplay} ${ord.purchaseTimeDisplay}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      openModal('customer-modal');
    } catch (err) {
      toast(err.message, true);
    }
  }

  function addOrderItemRow() {
    const container = document.getElementById('order-items-container');
    const row = document.createElement('div');
    row.className = 'order-item-row';
    const catOpts = state.categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
    row.innerHTML = `
      <input type="text" class="input item-name" placeholder="Название товара *" required />
      <select class="input item-category">${catOpts}</select>
      <input type="text" class="input item-subcategory" placeholder="Подкатегория" />
      <input type="number" class="input item-price" placeholder="Цена UZS *" min="0" required />
      <input type="number" class="input item-qty" value="1" min="1" required />
      <button type="button" class="btn btn-danger btn-sm remove-item-btn">✕</button>
    `;
    row.querySelector('.remove-item-btn').onclick = () => {
      if (container.children.length > 1) row.remove();
    };
    container.appendChild(row);
  }

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
  }

  // Event listeners
  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('login-error');
    errBox.classList.add('hidden');
    try {
      await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: document.getElementById('login-username').value,
          password: document.getElementById('login-password').value
        })
      });
      showApp();
      await loadAllData();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  });

  document.getElementById('logout-btn').addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    showLogin();
  });

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchSection(btn.dataset.section));
  });

  document.querySelectorAll('[data-goto]').forEach((btn) => {
    btn.addEventListener('click', () => switchSection(btn.dataset.goto));
  });

  document.getElementById('open-sidebar-btn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.add('open');
  });

  document.getElementById('close-sidebar-btn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.remove('open');
  });

  document.getElementById('refresh-btn').addEventListener('click', async () => {
    await loadAllData();
    toast('Данные обновлены');
  });

  document.getElementById('new-order-btn').addEventListener('click', () => {
    const container = document.getElementById('order-items-container');
    container.innerHTML = '';
    addOrderItemRow();
    document.getElementById('new-order-error').classList.add('hidden');
    openModal('new-order-modal');
  });

  document.getElementById('add-order-item-btn').addEventListener('click', addOrderItemRow);

  document.getElementById('new-order-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('new-order-error');
    errBox.classList.add('hidden');

    const rows = Array.from(document.querySelectorAll('#order-items-container .order-item-row'));
    const items = rows.map((row) => ({
      name: row.querySelector('.item-name').value.trim(),
      categoryId: Number(row.querySelector('.item-category').value),
      subcategory: row.querySelector('.item-subcategory').value.trim(),
      price: Number(row.querySelector('.item-price').value),
      quantity: Number(row.querySelector('.item-qty').value)
    }));

    try {
      const result = await api('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          orderNumber: document.getElementById('ord-number').value.trim() || undefined,
          customer: {
            id: document.getElementById('ord-customer-id').value.trim(),
            name: document.getElementById('ord-customer-name').value.trim()
          },
          items,
          paymentMethod: document.getElementById('ord-payment-method').value,
          paymentStatus: document.getElementById('ord-payment-status').value
        })
      });
      closeModal('new-order-modal');
      document.getElementById('new-order-form').reset();
      toast(result.notification?.sent
        ? `Заказ #${result.order.orderNumber} создан, уведомление отправлено в Telegram`
        : `Заказ #${result.order.orderNumber} сохранён (Telegram: ${result.notification?.error || 'не отправлено'})`);
      await loadAllData();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  });

  document.addEventListener('click', async (e) => {
    const closeId = e.target.closest('[data-close-modal]')?.dataset.closeModal;
    if (closeId) closeModal(closeId);

    const orderRow = e.target.closest('tr[data-order-id]');
    if (orderRow) openOrderModal(orderRow.dataset.orderId);

    const custRow = e.target.closest('tr[data-customer-id]');
    if (custRow) openCustomerModal(custRow.dataset.customerId);

    const delCatId = e.target.closest('[data-del-cat]')?.dataset.delCat;
    if (delCatId) {
      try {
        await api(`/api/categories/${delCatId}`, { method: 'DELETE' });
        toast('Категория удалена');
        await loadAllData();
      } catch (err) {
        toast(err.message, true);
      }
    }

    const delSubId = e.target.closest('[data-del-sub]')?.dataset.delSub;
    if (delSubId) {
      try {
        await api(`/api/subcategories/${delSubId}`, { method: 'DELETE' });
        toast('Подкатегория удалена');
        await loadCategories();
        renderCategories();
      } catch (err) {
        toast(err.message, true);
      }
    }
  });

  document.addEventListener('submit', async (e) => {
    const subForm = e.target.closest('form[data-add-sub-cat]');
    if (subForm) {
      e.preventDefault();
      const catId = subForm.dataset.addSubCat;
      const input = subForm.querySelector('input');
      try {
        await api(`/api/categories/${catId}/subcategories`, {
          method: 'POST',
          body: JSON.stringify({ name: input.value.trim() })
        });
        toast('Подкатегория добавлена');
        await loadCategories();
        renderCategories();
      } catch (err) {
        toast(err.message, true);
      }
    }
  });

  document.getElementById('create-category-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/categories', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('new-category-name').value.trim(),
          subcategories: document.getElementById('new-category-subs').value.trim()
        })
      });
      e.target.reset();
      toast('Категория создана');
      await loadAllData();
    } catch (err) {
      toast(err.message, true);
    }
  });

  document.getElementById('create-product-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/products', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('prod-name').value.trim(),
          categoryId: Number(document.getElementById('prod-category').value),
          subcategoryName: document.getElementById('prod-subcategory').value.trim(),
          price: Number(document.getElementById('prod-price').value)
        })
      });
      e.target.reset();
      toast('Товар сохранён');
      await loadProducts();
      renderProducts();
    } catch (err) {
      toast(err.message, true);
    }
  });

  document.getElementById('settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          storeName: document.getElementById('set-store-name').value.trim(),
          timezone: document.getElementById('set-timezone').value.trim(),
          notificationsEnabled: document.getElementById('set-notifications').checked
        })
      });
      toast('Настройки сохранены');
      await loadAllData();
    } catch (err) {
      toast(err.message, true);
    }
  });

  document.getElementById('check-webhook-btn').addEventListener('click', async () => {
    const box = document.getElementById('webhook-info-box');
    try {
      const data = await api('/api/settings/webhook');
      box.textContent = JSON.stringify(data, null, 2);
    } catch (err) {
      box.textContent = `Ошибка: ${err.message}`;
    }
  });

  document.getElementById('webhook-register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const box = document.getElementById('webhook-info-box');
    try {
      const data = await api('/api/settings/webhook', {
        method: 'POST',
        body: JSON.stringify({ url: document.getElementById('webhook-url-input').value.trim() })
      });
      box.textContent = JSON.stringify(data, null, 2);
      toast('HTTPS Webhook установлен');
    } catch (err) {
      toast(err.message, true);
    }
  });

  ['orders-search', 'orders-status-filter', 'orders-category-filter'].forEach((id) => {
    document.getElementById(id).addEventListener('input', async () => {
      await loadOrders();
      renderOrders();
    });
  });

  document.getElementById('customers-search').addEventListener('input', async () => {
    await loadCustomers();
    renderCustomers();
  });

  ['products-search', 'products-category-filter'].forEach((id) => {
    document.getElementById(id).addEventListener('input', async () => {
      await loadProducts();
      renderProducts();
    });
  });

  window.addEventListener('resize', () => {
    if (state.section === 'dashboard' && state.stats) {
      drawSalesChart(state.stats.dailySeries || []);
    }
  });

  checkAuthAndBoot();
})();
