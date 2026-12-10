require('dotenv').config();
const { createApp } = require('../src/server');

async function seed() {
  const { db, orderService, notificationService } = createApp();

  const sampleOrders = [
    {
      orderNumber: '10025',
      customer: { id: '123456789', name: 'Ali' },
      items: [
        { name: 'Телевизор Samsung', category: 'Электроника', subcategory: 'Телевизоры', price: 5500000, quantity: 1 },
        { name: 'Диван', category: 'Мебель', subcategory: 'Мягкая мебель', price: 3000000, quantity: 1 }
      ],
      paymentMethod: 'Click',
      paymentStatus: 'Оплачено',
      purchasedAt: new Date()
    },
    {
      orderNumber: '10026',
      customer: { id: '987654321', name: 'Madina' },
      items: [
        { name: 'Футболка', category: 'Одежда', subcategory: 'Повседневная одежда', price: 180000, quantity: 2 },
        { name: 'Кроссовки', category: 'Обувь', subcategory: 'Кроссовки', price: 650000, quantity: 1 }
      ],
      paymentMethod: 'Payme',
      paymentStatus: 'Оплачено',
      purchasedAt: new Date()
    },
    {
      orderNumber: '10027',
      customer: { id: '123456789', name: 'Ali' },
      items: [
        { name: 'Холодильник LG', category: 'Бытовая техника', subcategory: 'Холодильники', price: 7200000, quantity: 1 }
      ],
      paymentMethod: 'Uzum',
      paymentStatus: 'Оплачено',
      purchasedAt: new Date()
    }
  ];

  for (const raw of sampleOrders) {
    const { order, duplicate } = orderService.createOrder(raw);
    if (duplicate) {
      console.log(`⏭ Заказ #${order.orderNumber} уже существует.`);
    } else {
      console.log(`✅ Создан заказ #${order.orderNumber} на сумму ${order.totalAmount} UZS`);
      const notif = await notificationService.notifyNewOrder(order);
      console.log(`   Telegram уведомление: ${notif.sent ? 'отправлено' : notif.error || 'пропущено'}`);
    }
  }

  db.close();
}

seed().catch((err) => {
  console.error('❌ Ошибка seed:', err);
  process.exit(1);
});
