import {Clock, MapPin, ShieldCheck, Truck} from 'lucide-react';
import {motion} from 'motion/react';
import {Link} from 'react-router-dom';
import {
  CopyButton,
  FadeImage,
  ReadingProgressBar,
  WordRevealHeading,
} from '../components/MotionPrimitives';
import {
  SPRINGS,
  VIEWPORT_ONCE,
  fadeUp,
  hoverButton,
  slideFromSide,
  stagger,
  tapScale,
  useCanHover,
} from '../lib/motion';

export function AboutPage() {
  const canHover = useCanHover();

  return (
    <div className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-14 overflow-x-clip">
      <ReadingProgressBar />
      {/* Intro Split (#123 alternating left/right entrance) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        <motion.div
          variants={slideFromSide('left')}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_ONCE}
          className="lg:col-span-6 space-y-5"
        >
          <p className="text-xs sm:text-sm font-semibold text-[var(--brand)]">О площадке MyBazar</p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-slate-50 leading-tight text-balance">
            Удобный онлайн-базар для покупок по всему Узбекистану
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
            MyBazar объединяет покупателей и проверенных продавцов на одной понятной витрине.
            Мы делаем упор на прозрачное ценообразование в узбекских сумах, честные описания
            товаров и быстрое оформление заказа без лишних шагов.
          </p>
          <div className="pt-2 flex flex-wrap gap-3">
            <motion.div whileHover={hoverButton(canHover)} whileTap={tapScale} transition={SPRINGS.snappy}>
              <Link
                to="/catalog"
                className="inline-block rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] text-white font-semibold text-sm px-7 py-3 transition-colors"
              >
                Перейти в каталог
              </Link>
            </motion.div>
            <motion.div whileHover={hoverButton(canHover)} whileTap={tapScale} transition={SPRINGS.snappy}>
              <Link
                to="/"
                className="inline-block rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold text-sm px-6 py-3 transition-colors"
              >
                На главную
              </Link>
            </motion.div>
          </div>
        </motion.div>

        <motion.div
          variants={slideFromSide('right')}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_ONCE}
          className="lg:col-span-6"
        >
          <div className="aspect-[16/10] w-full rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800">
            <FadeImage
              src="/src/assets/images/about_mybazar_logistics_1796885948679.jpg"
              alt="Логистический центр и упаковка заказов MyBazar"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </motion.div>
      </section>

      {/* Delivery & Protection (#123 alternating sides + #124 hover bounce icons) */}
      <motion.section
        id="delivery"
        variants={stagger(0.08)}
        initial="hidden"
        whileInView="visible"
        viewport={VIEWPORT_ONCE}
        className="grid grid-cols-1 md:grid-cols-3 gap-6"
      >
        <motion.div
          variants={slideFromSide('left')}
          whileHover={canHover ? 'hover' : undefined}
          className="season-card rounded-3xl border p-6 space-y-3"
        >
          <motion.div
            variants={{hover: {y: -4, scale: 1.08}}}
            transition={SPRINGS.bouncy}
            className="w-11 h-11 rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center"
          >
            <Truck className="w-5 h-5" aria-hidden="true" />
          </motion.div>
          <WordRevealHeading
            text="Доставка по регионам"
            className="font-display text-lg font-bold text-slate-900 dark:text-slate-100"
          />
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Отправляем заказы по Ташкенту в течение 1–2 рабочих дней и доставляем во все
            области Узбекистана. При заказе от 500 000 сум доставка бесплатная.
          </p>
        </motion.div>

        <motion.div
          id="protection"
          variants={slideFromSide('right')}
          whileHover={canHover ? 'hover' : undefined}
          className="season-card rounded-3xl border p-6 space-y-3"
        >
          <motion.div
            variants={{hover: {y: -4, scale: 1.08}}}
            transition={SPRINGS.bouncy}
            className="w-11 h-11 rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center"
          >
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </motion.div>
          <WordRevealHeading
            text="Защита покупателей"
            className="font-display text-lg font-bold text-slate-900 dark:text-slate-100"
          />
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Вы всегда можете осмотреть посылку при получении, оплатить наличными курьеру или
            банковской картой Uzcard, Humo и Visa.
          </p>
        </motion.div>

        <motion.div
          variants={slideFromSide('left')}
          whileHover={canHover ? 'hover' : undefined}
          className="season-card rounded-3xl border p-6 space-y-3"
        >
          <motion.div
            variants={{hover: {y: -4, scale: 1.08}}}
            transition={SPRINGS.bouncy}
            className="w-11 h-11 rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center"
          >
            <Clock className="w-5 h-5" aria-hidden="true" />
          </motion.div>
          <WordRevealHeading
            text="Ежедневная поддержка"
            className="font-display text-lg font-bold text-slate-900 dark:text-slate-100"
          />
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Служба поддержки MyBazar работает ежедневно с 09:00 до 21:00, помогая уточнить
            статус заказа и условия возврата.
          </p>
        </motion.div>
      </motion.section>

      {/* Contacts (#129 copy buttons) */}
      <motion.section
        variants={fadeUp}
        initial="hidden"
        whileInView="visible"
        viewport={VIEWPORT_ONCE}
        className="season-card rounded-3xl border p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6"
      >
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--brand)]">
            <MapPin className="w-4 h-4" aria-hidden="true" />
            <span>Офис и пункт выдачи в Ташкенте</span>
          </div>
          <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-1.5">
            <span>ул. Амира Темура, 108 · +998 (71) 200-45-90</span>
            <CopyButton value="+998 (71) 200-45-90" label="Скопировать телефон" />
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
            <span>Электронная почта: support@mybazar.uz</span>
            <CopyButton value="support@mybazar.uz" label="Скопировать email" />
          </p>
        </div>
        <motion.div whileHover={hoverButton(canHover)} whileTap={tapScale} transition={SPRINGS.snappy}>
          <Link
            to="/catalog"
            className="inline-block rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] text-white font-semibold text-sm px-7 py-3 transition-colors whitespace-nowrap shrink-0"
          >
            Открыть каталог
          </Link>
        </motion.div>
      </motion.section>
    </div>
  );
}
