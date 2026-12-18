import {
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {auth, db} from '../firebase';
import type {PaymentMethod} from '../types/marketplace';
import {botApiUrl} from './botApi';
import {formatUzs} from './format';

export function buildChatId(uidA: string, uidB: string): string {
  const cleanA = uidA.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
  const cleanB = uidB.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
  const [first, second] = [cleanA, cleanB].sort();
  return `${first}__${second}`.slice(0, 128);
}

export interface OrderSellerItemInput {
  productId: string;
  title: string;
  price: number;
  quantity: number;
  sellerUid?: string;
  sellerName?: string;
}

export async function sendOrderChatNotifications(params: {
  buyerUid: string;
  buyerName: string;
  orderNumber: string;
  paymentMethod: PaymentMethod;
  items: OrderSellerItemInput[];
}): Promise<string[]> {
  const {buyerUid, buyerName, orderNumber, paymentMethod, items} = params;

  const groupedBySeller = new Map<
    string,
    {sellerUid: string; sellerName: string; items: OrderSellerItemInput[]}
  >();

  for (const item of items) {
    const sellerUid = item.sellerUid?.trim();
    if (!sellerUid) continue;
    const sellerName = (item.sellerName?.trim() || 'Продавец').slice(0, 100);
    const existing = groupedBySeller.get(sellerUid);
    if (existing) {
      existing.items.push(item);
    } else {
      groupedBySeller.set(sellerUid, {sellerUid, sellerName, items: [item]});
    }
  }

  const createdChatIds: string[] = [];
  const safeBuyerName = (buyerName.trim() || 'Покупатель').slice(0, 100);

  for (const group of groupedBySeller.values()) {
    const chatId = buildChatId(buyerUid, group.sellerUid);
    const participants =
      buyerUid === group.sellerUid ? [buyerUid] : [buyerUid, group.sellerUid];

    const firstItem = group.items[0];
    const sellerTotal = group.items.reduce(
      (sum, it) => sum + Math.round(it.price * it.quantity),
      0,
    );

    const itemsSummary = group.items
      .map((it) => `«${it.title}» (${it.quantity} шт.)`)
      .join(', ');

    const paymentLine =
      paymentMethod === 'card'
        ? 'Покупатель оплатил по карте.'
        : 'Покупатель выбрал оплату наличными.';

    const messageText = `Здравствуйте! У вас купили ${itemsSummary} (заказ ${orderNumber}, сумма ${formatUzs(sellerTotal)}). ${paymentLine}`.slice(
      0,
      1500,
    );

    const lastProductTitle = firstItem.title.slice(0, 140) || 'Товар';
    const lastMessagePreview = messageText.slice(0, 600);
    const chatRef = doc(db, 'chats', chatId);
    const messageId = `msg-${crypto.randomUUID()}`;
    const messageRef = doc(db, 'chats', chatId, 'messages', messageId);

    const existingChatSnap = await getDoc(chatRef);
    const batch = writeBatch(db);

    if (existingChatSnap.exists()) {
      batch.update(chatRef, {
        buyerName: safeBuyerName,
        sellerName: group.sellerName,
        lastProductId: firstItem.productId,
        lastProductTitle,
        lastMessage: lastMessagePreview,
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(chatRef, {
        id: chatId,
        participants,
        buyerUid,
        buyerName: safeBuyerName,
        sellerUid: group.sellerUid,
        sellerName: group.sellerName,
        lastProductId: firstItem.productId,
        lastProductTitle,
        lastMessage: lastMessagePreview,
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(messageRef, {
      id: messageId,
      senderUid: buyerUid,
      senderName: safeBuyerName,
      text: messageText,
      type: 'order',
      orderNumber,
      paymentMethod,
      productTitle: lastProductTitle,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    createdChatIds.push(chatId);
  }

  return createdChatIds;
}

export async function sendChatMessage(params: {
  chatId: string;
  senderUid: string;
  senderName: string;
  text: string;
  fallbackPartner?: {
    buyerUid: string;
    buyerName: string;
    sellerUid: string;
    sellerName: string;
    productId: string;
    productTitle: string;
  };
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, 1500);
  if (!cleanText) return;

  const safeSenderName = (params.senderName.trim() || 'Пользователь').slice(0, 100);
  const chatRef = doc(db, 'chats', params.chatId);
  const messageId = `msg-${crypto.randomUUID()}`;
  const messageRef = doc(db, 'chats', params.chatId, 'messages', messageId);

  const existingSnap = await getDoc(chatRef);
  const batch = writeBatch(db);

  if (existingSnap.exists()) {
    batch.update(chatRef, {
      lastMessage: cleanText.slice(0, 600),
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else if (params.fallbackPartner) {
    const p = params.fallbackPartner;
    const participants =
      p.buyerUid === p.sellerUid ? [p.buyerUid] : [p.buyerUid, p.sellerUid];
    batch.set(chatRef, {
      id: params.chatId,
      participants,
      buyerUid: p.buyerUid,
      buyerName: (p.buyerName.trim() || 'Покупатель').slice(0, 100),
      sellerUid: p.sellerUid,
      sellerName: (p.sellerName.trim() || 'Продавец').slice(0, 100),
      lastProductId: p.productId,
      lastProductTitle: p.productTitle.slice(0, 140) || 'Товар',
      lastMessage: cleanText.slice(0, 600),
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    throw new Error('Чат не найден');
  }

  batch.set(messageRef, {
    id: messageId,
    senderUid: params.senderUid,
    senderName: safeSenderName,
    text: cleanText,
    type: 'text',
    createdAt: serverTimestamp(),
  });

  await batch.commit();

  void (async () => {
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) return;
      await fetch(botApiUrl('/api/bot/events/chat'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({chatId: params.chatId, messageId}),
      });
    } catch {
      // Non-blocking
    }
  })();
}
