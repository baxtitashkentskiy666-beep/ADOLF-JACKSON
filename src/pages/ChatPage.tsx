import {
  collection,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  CreditCard,
  Loader2,
  MessageCircle,
  Send,
  ShoppingBag,
  User,
  UserPlus,
  Wallet,
} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {Link, useSearchParams} from 'react-router-dom';
import {EmptyState} from '../components/EmptyState';
import {MotionButton, ShimmerBlock} from '../components/MotionPrimitives';
import {useAuth} from '../context/AuthContext';
import {db} from '../firebase';
import {EASE_SMOOTH, fadeIn, fadeUpCompact, scaleIn} from '../lib/motion';
import type {ChatMessage, ChatThread} from '../types/marketplace';
import {botApiUrl} from '../utils/botApi';
import {buildChatId, sendChatMessage} from '../utils/chat';

function parseIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function formatChatTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ChatPage() {
  const {user, authReady, authBusy, openAuthModal} = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const paramChatId = searchParams.get('chatId') ?? '';
  const paramSellerUid = searchParams.get('sellerUid') ?? '';
  const paramSellerName = searchParams.get('sellerName') ?? 'Продавец';
  const paramProductId = searchParams.get('productId') ?? '';
  const paramProductTitle = searchParams.get('productTitle') ?? 'Товар';

  const [chats, setChats] = useState<ChatThread[]>([]);
  const [loadingChats, setLoadingChats] = useState(true);
  const [selectedChatId, setSelectedChatId] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Subscribe to user's chat threads
  useEffect(() => {
    if (!authReady || !user) {
      setChats([]);
      setLoadingChats(false);
      return;
    }

    setLoadingChats(true);
    const q = query(
      collection(db, 'chats'),
      where('participants', 'array-contains', user.uid),
    );

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: ChatThread[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: typeof data.id === 'string' ? data.id : d.id,
              participants: Array.isArray(data.participants) ? data.participants : [],
              buyerUid: typeof data.buyerUid === 'string' ? data.buyerUid : '',
              buyerName: typeof data.buyerName === 'string' ? data.buyerName : 'Покупатель',
              sellerUid: typeof data.sellerUid === 'string' ? data.sellerUid : '',
              sellerName: typeof data.sellerName === 'string' ? data.sellerName : 'Продавец',
              lastProductId: typeof data.lastProductId === 'string' ? data.lastProductId : '',
              lastProductTitle:
                typeof data.lastProductTitle === 'string' ? data.lastProductTitle : 'Товар',
              lastMessage: typeof data.lastMessage === 'string' ? data.lastMessage : '',
              lastMessageAt: parseIso(data.lastMessageAt),
              createdAt: parseIso(data.createdAt),
              updatedAt: parseIso(data.updatedAt),
            };
          })
          .sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt));

        setChats(list);
        setLoadingChats(false);
        void (async () => {
          try {
            const idToken = await user.getIdToken();
            await fetch(botApiUrl('/api/bot/chats-sync'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({chats: list}),
            });
          } catch {
            // Non-blocking sync
          }
        })();
      },
      () => {
        setChatError('Не удалось загрузить список чатов.');
        setLoadingChats(false);
      },
    );

    return unsubscribe;
  }, [authReady, user]);

  // Determine active chat from URL params or list
  useEffect(() => {
    if (!user) return;
    if (paramChatId) {
      setSelectedChatId(paramChatId);
      return;
    }
    if (paramSellerUid) {
      setSelectedChatId(buildChatId(user.uid, paramSellerUid));
      return;
    }
    if (!selectedChatId && chats.length > 0) {
      setSelectedChatId(chats[0].id);
    }
  }, [user, paramChatId, paramSellerUid, chats, selectedChatId]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === selectedChatId) ?? null,
    [chats, selectedChatId],
  );

  // Subscribe to messages for selectedChatId
  useEffect(() => {
    if (!user || !selectedChatId) {
      setMessages([]);
      return;
    }

    if (!activeChat && !paramSellerUid) {
      setMessages([]);
      return;
    }

    if (!activeChat && paramSellerUid) {
      setMessages([]);
      return;
    }

    setLoadingMessages(true);
    const q = query(
      collection(db, 'chats', selectedChatId, 'messages'),
      orderBy('createdAt', 'asc'),
    );

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const loaded: ChatMessage[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: typeof data.id === 'string' ? data.id : d.id,
            senderUid: typeof data.senderUid === 'string' ? data.senderUid : '',
            senderName: typeof data.senderName === 'string' ? data.senderName : 'Пользователь',
            text: typeof data.text === 'string' ? data.text : '',
            type: data.type === 'order' ? 'order' : 'text',
            orderNumber: typeof data.orderNumber === 'string' ? data.orderNumber : undefined,
            paymentMethod:
              data.paymentMethod === 'card' || data.paymentMethod === 'cash'
                ? data.paymentMethod
                : undefined,
            productTitle: typeof data.productTitle === 'string' ? data.productTitle : undefined,
            createdAt: parseIso(data.createdAt),
          };
        });
        setMessages(loaded);
        setLoadingMessages(false);
      },
      () => {
        setLoadingMessages(false);
      },
    );

    return unsubscribe;
  }, [user, selectedChatId, activeChat, paramSellerUid]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({behavior: 'smooth'});
  }, [messages.length]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !selectedChatId || !draftText.trim() || sending) return;
    setChatError(null);
    setSending(true);
    try {
      await sendChatMessage({
        chatId: selectedChatId,
        senderUid: user.uid,
        senderName: user.displayName || user.email?.split('@')[0] || 'Пользователь',
        text: draftText,
        fallbackPartner:
          !activeChat && paramSellerUid
            ? {
                buyerUid: user.uid,
                buyerName: user.displayName || user.email?.split('@')[0] || 'Покупатель',
                sellerUid: paramSellerUid,
                sellerName: paramSellerName,
                productId: paramProductId || 'product',
                productTitle: paramProductTitle,
              }
            : undefined,
      });
      setDraftText('');
    } catch {
      setChatError('Не удалось отправить сообщение. Попробуйте ещё раз.');
    } finally {
      setSending(false);
    }
  };

  const getPartnerLabel = (thread: ChatThread): string => {
    if (!user) return thread.sellerName;
    if (thread.buyerUid === thread.sellerUid) {
      return `${thread.sellerName} (Ваш товар)`;
    }
    return thread.buyerUid === user.uid ? thread.sellerName : thread.buyerName;
  };

  if (!authReady) {
    return (
      <div className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8">
        <ShimmerBlock className="h-96 rounded-3xl border border-slate-200 dark:border-slate-800" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex-1 flex items-center justify-center max-w-lg w-full mx-auto px-4 sm:px-6 py-12">
        <motion.div
          variants={scaleIn}
          initial="hidden"
          animate="visible"
          className="season-card w-full rounded-3xl border p-8 text-center space-y-5"
        >
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center">
            <UserPlus className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-slate-50">
            Чат с продавцами и покупателями
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Войдите в аккаунт, чтобы видеть уведомления о покупках, выбранном способе оплаты и
            переписываться с продавцами.
          </p>
          <MotionButton
            type="button"
            disabled={authBusy}
            onClick={() => openAuthModal('login')}
            className="w-full rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] text-white font-semibold text-sm py-3.5 px-6 transition-colors cursor-pointer"
          >
            Войти в аккаунт
          </MotionButton>
        </motion.div>
      </div>
    );
  }

  const showVirtualDraftHeader = !activeChat && Boolean(paramSellerUid);

  return (
    <motion.div
      variants={fadeUpCompact}
      initial="hidden"
      animate="visible"
      className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8 space-y-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50">
            Чат
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Сообщения по заказам, способам оплаты и вопросам о товарах.
          </p>
        </div>

        <Link
          to="/catalog"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--brand)] hover:opacity-80"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>В каталог</span>
        </Link>
      </div>

      {loadingChats ? (
        <ShimmerBlock className="h-96 rounded-3xl border border-slate-200 dark:border-slate-800" />
      ) : chats.length === 0 && !showVirtualDraftHeader ? (
        <EmptyState
          icon="box"
          title="Сообщений пока нет"
          description="После оформления заказа продавец автоматически получит сообщение в этом чате с информацией о товаре и способе оплаты."
          actionLabel="Перейти к товарам"
          actionTo="/catalog"
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[520px]">
          {/* Conversations List */}
          <aside className="season-card lg:col-span-4 rounded-3xl border overflow-hidden flex flex-col">
            <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Диалоги ({chats.length})
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-[520px]">
              {chats.map((thread) => {
                const isSelected = thread.id === selectedChatId;
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => {
                      setSelectedChatId(thread.id);
                      setSearchParams({chatId: thread.id});
                    }}
                    className={`w-full text-left px-4 py-3.5 transition-colors flex items-start gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--brand-soft)]'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 text-[var(--brand)] flex items-center justify-center shrink-0">
                      <User className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {getPartnerLabel(thread)}
                        </p>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {formatChatTime(thread.lastMessageAt)}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-[var(--brand)] truncate mt-0.5">
                        {thread.lastProductTitle}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                        {thread.lastMessage}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Active Conversation */}
          <section className="season-card lg:col-span-8 rounded-3xl border flex flex-col overflow-hidden">
            {activeChat || showVirtualDraftHeader ? (
              <>
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0">
                      <MessageCircle className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                        {activeChat ? getPartnerLabel(activeChat) : paramSellerName}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        Товар: {activeChat ? activeChat.lastProductTitle : paramProductTitle}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex-1 p-4 sm:p-5 space-y-3 overflow-y-auto max-h-[420px] bg-slate-50/50 dark:bg-[#0B1120]/50">
                  {loadingMessages ? (
                    <div className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
                      Загрузка сообщений...
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="text-sm text-slate-500 dark:text-slate-400 text-center py-10">
                      Напишите сообщение, чтобы начать общение с продавцом.
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isMine = msg.senderUid === user.uid;
                      if (msg.type === 'order') {
                        return (
                          <motion.div
                            key={msg.id}
                            initial={{opacity: 0, y: 8}}
                            animate={{opacity: 1, y: 0}}
                            transition={{duration: 0.22, ease: EASE_SMOOTH}}
                            className="flex justify-center"
                          >
                            <div className="w-full max-w-lg rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/90 dark:bg-emerald-950/35 p-4 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                                <span className="inline-flex items-center gap-1.5">
                                  <ShoppingBag className="w-4 h-4 shrink-0" aria-hidden="true" />
                                  <span>
                                    Уведомление о покупке {msg.orderNumber ?? ''}
                                  </span>
                                </span>
                                {msg.paymentMethod && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-white/90 dark:bg-slate-900 px-2.5 py-0.5 text-[11px] font-bold text-slate-800 dark:text-slate-100 border border-emerald-200/80 dark:border-emerald-800">
                                    {msg.paymentMethod === 'card' ? (
                                      <>
                                        <CreditCard className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
                                        <span>Оплачено картой</span>
                                      </>
                                    ) : (
                                      <>
                                        <Wallet className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                                        <span>Наличными</span>
                                      </>
                                    )}
                                  </span>
                                )}
                              </div>
                              <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                                {msg.text}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-right tabular-nums">
                                {msg.senderName} · {formatChatTime(msg.createdAt)}
                              </p>
                            </div>
                          </motion.div>
                        );
                      }

                      return (
                        <motion.div
                          key={msg.id}
                          initial={{opacity: 0, y: 6}}
                          animate={{opacity: 1, y: 0}}
                          transition={{duration: 0.18, ease: EASE_SMOOTH}}
                          className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                              isMine
                                ? 'bg-[var(--brand-solid)] text-white rounded-br-sm'
                                : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-bl-sm'
                            }`}
                          >
                            <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                            <p
                              className={`mt-1 text-[10px] text-right tabular-nums ${
                                isMine ? 'text-white/75' : 'text-slate-400'
                              }`}
                            >
                              {formatChatTime(msg.createdAt)}
                            </p>
                          </div>
                        </motion.div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                <AnimatePresence>
                  {chatError && (
                    <motion.p
                      variants={fadeIn}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      role="alert"
                      className="px-4 py-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30"
                    >
                      {chatError}
                    </motion.p>
                  )}
                </AnimatePresence>

                <form
                  onSubmit={handleSend}
                  className="p-3 sm:p-4 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2.5"
                >
                  <input
                    type="text"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    maxLength={1500}
                    placeholder="Написать сообщение..."
                    aria-label="Текст сообщения"
                    className="flex-1 min-w-0 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15"
                  />
                  <MotionButton
                    type="submit"
                    disabled={sending || !draftText.trim()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] disabled:opacity-50 text-white font-semibold text-sm px-5 py-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {sending ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">Отправить</span>
                  </MotionButton>
                </form>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500 dark:text-slate-400">
                Выберите диалог слева
              </div>
            )}
          </section>
        </div>
      )}
    </motion.div>
  );
}
