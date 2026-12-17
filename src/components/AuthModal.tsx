import {Eye, EyeOff, Loader2, Lock, Mail, User, X} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {useAuth, type AuthModalTab} from '../context/AuthContext';
import {
  EASE_SMOOTH,
  SPRINGS,
  fadeIn,
  modalFormScaleIn,
  shakeX,
  tabSlideX,
  tapScale,
} from '../lib/motion';
import {useEscapeKey, useScrollLock} from '../lib/useOverlayLock';
import {MyBazarLogo} from './Logo';
import {MotionButton, SvgCheckmark} from './MotionPrimitives';
import {OverlayPortal} from './OverlayPortal';

function GoogleGlyph() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function getPasswordStrengthRatio(pw: string): {ratio: number; tier: 'weak' | 'medium' | 'strong'} {
  if (pw.length === 0) return {ratio: 0, tier: 'weak'};
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10) score += 1;
  if (/[A-Z]/.test(pw) || /\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;
  const ratio = Math.min(1, Math.max(0.25, score / 4));
  const tier = score <= 1 ? 'weak' : score <= 2 ? 'medium' : 'strong';
  return {ratio, tier};
}

export function AuthModal() {
  const {
    authModalOpen,
    authModalTab,
    authBusy,
    authError,
    openAuthModal,
    closeAuthModal,
    clearAuthError,
    registerWithEmail,
    signInWithEmail,
    signInWithGoogle,
  } = useAuth();

  const shouldReduceMotion = useReducedMotion();
  const [tab, setTab] = useState<AuthModalTab>(authModalTab);
  const [nickname, setNickname] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [shakeTick, setShakeTick] = useState(0);

  useEffect(() => {
    if (authModalOpen) {
      setTab(authModalTab);
      setShowPassword(false);
    }
  }, [authModalOpen, authModalTab]);

  useEffect(() => {
    if (authError) {
      setShakeTick((prev) => prev + 1);
    }
  }, [authError]);

  useScrollLock(authModalOpen);
  useEscapeKey(authModalOpen, closeAuthModal);

  const switchTab = (nextTab: AuthModalTab) => {
    setTab(nextTab);
    clearAuthError();
    openAuthModal(nextTab);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (tab === 'register') {
      await registerWithEmail(nickname, email, password);
    } else {
      await signInWithEmail(email, password);
    }
  };

  const nicknameValid = nickname.trim().length >= 2 && nickname.trim().length <= 40;
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const passwordValid = password.length >= 6 && password.length <= 128;
  const strength = useMemo(() => getPasswordStrengthRatio(password), [password]);

  return (
    <OverlayPortal>
      <AnimatePresence>
        {authModalOpen && (
          <div key="auth-modal-portal" className="contents">
            <motion.div
              variants={fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="fixed inset-0 z-[var(--z-backdrop)] bg-slate-900/45 dark:bg-black/65 backdrop-blur-xs overflow-hidden touch-none"
              onClick={closeAuthModal}
            >
              {/* Two slowly drifting soft blurred circles in auth backdrop (#80) */}
              {!shouldReduceMotion && (
                <>
                  <motion.div
                    aria-hidden="true"
                    animate={{x: [-24, 32, -24], y: [-18, 22, -18], scale: [1, 1.06, 1]}}
                    transition={{duration: 18, repeat: Infinity, ease: 'easeInOut'}}
                    className="pointer-events-none absolute -top-20 -left-16 w-80 h-80 rounded-full bg-[var(--brand)]/20 blur-3xl"
                  />
                  <motion.div
                    aria-hidden="true"
                    animate={{x: [24, -30, 24], y: [18, -24, 18], scale: [1, 1.08, 1]}}
                    transition={{duration: 18, repeat: Infinity, ease: 'easeInOut', delay: 2}}
                    className="pointer-events-none absolute -bottom-24 -right-16 w-96 h-96 rounded-full bg-sky-400/20 blur-3xl"
                  />
                </>
              )}
            </motion.div>

            <div
              className="fixed inset-0 z-[var(--z-overlay)] flex items-center justify-center p-3 sm:p-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pointer-events-none"
              role="dialog"
              aria-modal="true"
              aria-labelledby="auth-modal-title"
            >
              {/* Form card (#72 scale 0.97 -> 1, opacity) */}
              <motion.div
                variants={modalFormScaleIn}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="pointer-events-auto relative w-full max-w-[430px] max-h-[calc(100dvh-1.5rem-env(safe-area-inset-bottom))] rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-2xl shadow-slate-900/15 dark:shadow-black/50 flex flex-col overflow-hidden"
              >
                <MotionButton
                  type="button"
                  onClick={closeAuthModal}
                  aria-label="Закрыть окно входа"
                  className="absolute top-3.5 right-3.5 z-10 p-2 rounded-full text-slate-400 [@media(hover:hover)]:hover:text-slate-700 dark:[@media(hover:hover)]:hover:text-slate-200 [@media(hover:hover)]:hover:bg-slate-100 dark:[@media(hover:hover)]:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </MotionButton>

                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-7">

            <div className="flex flex-col items-center text-center">
              <MyBazarLogo />
              <h2
                id="auth-modal-title"
                className="mt-4 font-display text-xl font-extrabold text-slate-900 dark:text-slate-50"
              >
                {tab === 'register' ? 'Создайте аккаунт' : 'С возвращением'}
              </h2>
              <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {tab === 'register'
                  ? 'Выберите никнейм, укажите почту и придумайте пароль'
                  : 'Войдите по почте и паролю или через Google'}
              </p>
            </div>

            {/* Segmented Tab Switcher (#61 layoutId + #79 underline feedback on inactive hover) */}
            <div className="mt-5 grid grid-cols-2 rounded-full bg-slate-100 dark:bg-slate-800 p-1">
              <button
                type="button"
                onClick={() => switchTab('register')}
                className={`relative rounded-full py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  tab === 'register'
                    ? 'text-[var(--brand)]'
                    : 'text-slate-600 dark:text-slate-400 [@media(hover:hover)]:hover:text-slate-900 dark:[@media(hover:hover)]:hover:text-slate-100'
                }`}
              >
                {tab === 'register' && (
                  <motion.span
                    layoutId="auth-modal-tab-pill"
                    transition={SPRINGS.snappy}
                    className="absolute inset-0 rounded-full bg-white dark:bg-[#111827] shadow-sm"
                  />
                )}
                <span className={`relative z-10 ${tab !== 'register' ? 'link-underline-grow' : ''}`}>
                  Регистрация
                </span>
              </button>
              <button
                type="button"
                onClick={() => switchTab('login')}
                className={`relative rounded-full py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  tab === 'login'
                    ? 'text-[var(--brand)]'
                    : 'text-slate-600 dark:text-slate-400 [@media(hover:hover)]:hover:text-slate-900 dark:[@media(hover:hover)]:hover:text-slate-100'
                }`}
              >
                {tab === 'login' && (
                  <motion.span
                    layoutId="auth-modal-tab-pill"
                    transition={SPRINGS.snappy}
                    className="absolute inset-0 rounded-full bg-white dark:bg-[#111827] shadow-sm"
                  />
                )}
                <span className={`relative z-10 ${tab !== 'login' ? 'link-underline-grow' : ''}`}>
                  Вход
                </span>
              </button>
            </div>

            {/* Form with X shake (#76) & directional tab crossfade (#71) */}
            <motion.form
              key={`auth-form-${shakeTick}`}
              animate={shakeTick > 0 && !shouldReduceMotion ? shakeX : undefined}
              onSubmit={handleSubmit}
              className="mt-5 space-y-3.5 overflow-hidden"
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={tab}
                  variants={shouldReduceMotion ? fadeIn : tabSlideX(tab === 'register' ? -1 : 1)}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                  className="space-y-3.5"
                >
                  {tab === 'register' && (
                    <div>
                      <motion.label
                        htmlFor="auth-nickname"
                        animate={
                          shouldReduceMotion
                            ? undefined
                            : {y: focusedField === 'nickname' || nickname.length > 0 ? -2 : 0}
                        }
                        transition={SPRINGS.snappy}
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Никнейм
                      </motion.label>
                      <div className="relative">
                        <User
                          className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          id="auth-nickname"
                          type="text"
                          required
                          minLength={2}
                          maxLength={40}
                          value={nickname}
                          onFocus={() => setFocusedField('nickname')}
                          onBlur={() => setFocusedField(null)}
                          onChange={(e) => setNickname(e.target.value)}
                          placeholder="Придумайте ник"
                          className={`w-full rounded-xl border bg-white dark:bg-[#0F172A] pl-10 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-[var(--brand)]/20 focus:outline-none transition-colors ${
                            nicknameValid
                              ? 'border-emerald-500/80 focus:border-emerald-600'
                              : 'border-slate-300 dark:border-slate-700 focus:border-[var(--brand)]'
                          }`}
                        />
                        {nicknameValid && (
                          <span className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
                            <SvgCheckmark />
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <div>
                    <motion.label
                      htmlFor="auth-email"
                      animate={
                        shouldReduceMotion
                          ? undefined
                          : {y: focusedField === 'email' || email.length > 0 ? -2 : 0}
                      }
                      transition={SPRINGS.snappy}
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Email
                    </motion.label>
                    <div className="relative">
                      <Mail
                        className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="auth-email"
                        type="email"
                        required
                        value={email}
                        onFocus={() => setFocusedField('email')}
                        onBlur={() => setFocusedField(null)}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com"
                        className={`w-full rounded-xl border bg-white dark:bg-[#0F172A] pl-10 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-[var(--brand)]/20 focus:outline-none transition-colors ${
                          emailValid
                            ? 'border-emerald-500/80 focus:border-emerald-600'
                            : 'border-slate-300 dark:border-slate-700 focus:border-[var(--brand)]'
                        }`}
                      />
                      {emailValid && (
                        <span className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
                          <SvgCheckmark />
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    <motion.label
                      htmlFor="auth-password"
                      animate={
                        shouldReduceMotion
                          ? undefined
                          : {y: focusedField === 'password' || password.length > 0 ? -2 : 0}
                      }
                      transition={SPRINGS.snappy}
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Пароль
                    </motion.label>
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        maxLength={128}
                        value={password}
                        onFocus={() => setFocusedField('password')}
                        onBlur={() => setFocusedField(null)}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Минимум 6 символов"
                        className={`w-full rounded-xl border bg-white dark:bg-[#0F172A] pl-10 pr-16 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-[var(--brand)]/20 focus:outline-none transition-colors ${
                          passwordValid
                            ? 'border-emerald-500/80 focus:border-emerald-600'
                            : 'border-slate-300 dark:border-slate-700 focus:border-[var(--brand)]'
                        }`}
                      />
                      {passwordValid && (
                        <span className="absolute right-10 top-1/2 -translate-y-1/2 pointer-events-none">
                          <SvgCheckmark />
                        </span>
                      )}
                      {/* Show/hide password icon with rotate + crossfade (#73) */}
                      <motion.button
                        type="button"
                        whileTap={tapScale}
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 [@media(hover:hover)]:hover:text-slate-700 dark:[@media(hover:hover)]:hover:text-slate-200 cursor-pointer w-5 h-5 flex items-center justify-center"
                      >
                        <AnimatePresence mode="wait" initial={false}>
                          {showPassword ? (
                            <motion.span
                              key="eye-off"
                              initial={shouldReduceMotion ? {opacity: 0} : {opacity: 0, rotate: -25, scale: 0.85}}
                              animate={{opacity: 1, rotate: 0, scale: 1}}
                              exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, rotate: 25, scale: 0.85}}
                              transition={{duration: 0.16, ease: EASE_SMOOTH}}
                              className="inline-flex"
                            >
                              <EyeOff className="w-4 h-4" />
                            </motion.span>
                          ) : (
                            <motion.span
                              key="eye"
                              initial={shouldReduceMotion ? {opacity: 0} : {opacity: 0, rotate: 25, scale: 0.85}}
                              animate={{opacity: 1, rotate: 0, scale: 1}}
                              exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, rotate: -25, scale: 0.85}}
                              transition={{duration: 0.16, ease: EASE_SMOOTH}}
                              className="inline-flex"
                            >
                              <Eye className="w-4 h-4" />
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </motion.button>
                    </div>

                    {/* Password strength indicator using scaleX + opacity (#74) */}
                    {tab === 'register' && password.length > 0 && (
                      <div
                        aria-hidden="true"
                        className="mt-2 h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden relative"
                      >
                        <motion.div
                          initial={false}
                          animate={{
                            scaleX: strength.ratio,
                            opacity: strength.tier === 'weak' ? 1 : 0,
                          }}
                          transition={{duration: 0.22, ease: EASE_SMOOTH}}
                          style={{transformOrigin: 'left'}}
                          className="absolute inset-0 rounded-full bg-red-500"
                        />
                        <motion.div
                          initial={false}
                          animate={{
                            scaleX: strength.ratio,
                            opacity: strength.tier === 'medium' ? 1 : 0,
                          }}
                          transition={{duration: 0.22, ease: EASE_SMOOTH}}
                          style={{transformOrigin: 'left'}}
                          className="absolute inset-0 rounded-full bg-amber-500"
                        />
                        <motion.div
                          initial={false}
                          animate={{
                            scaleX: strength.ratio,
                            opacity: strength.tier === 'strong' ? 1 : 0,
                          }}
                          transition={{duration: 0.22, ease: EASE_SMOOTH}}
                          style={{transformOrigin: 'left'}}
                          className="absolute inset-0 rounded-full bg-emerald-500"
                        />
                      </div>
                    )}
                  </div>
                </motion.div>
              </AnimatePresence>

              <AnimatePresence>
                {authError && (
                  <motion.div
                    role="alert"
                    initial={{opacity: 0, y: -6}}
                    animate={{opacity: 1, y: 0}}
                    exit={{opacity: 0, y: -4}}
                    transition={{duration: 0.2}}
                    className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 leading-relaxed"
                  >
                    {authError}
                  </motion.div>
                )}
              </AnimatePresence>

              <motion.div
                key={`btn-shake-${shakeTick}`}
                animate={shakeTick > 0 && !shouldReduceMotion ? shakeX : undefined}
              >
                <MotionButton
                  type="submit"
                  disabled={authBusy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[var(--brand-solid)] [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] disabled:opacity-60 text-white font-semibold text-sm py-3 px-6 transition-colors cursor-pointer"
                >
                  {authBusy && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
                  <span>
                    {authBusy
                      ? 'Подождите...'
                      : tab === 'register'
                        ? 'Зарегистрироваться'
                        : 'Войти'}
                  </span>
                </MotionButton>
              </motion.div>
            </motion.form>

            <div className="relative my-5">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200 dark:border-slate-700" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-white dark:bg-[#111827] px-3 text-slate-400 dark:text-slate-500 font-medium">
                  или
                </span>
              </div>
            </div>

            <MotionButton
              type="button"
              disabled={authBusy}
              onClick={() => void signInWithGoogle()}
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] [@media(hover:hover)]:hover:bg-slate-50 dark:[@media(hover:hover)]:hover:bg-slate-800 disabled:opacity-60 text-slate-800 dark:text-slate-100 font-semibold text-sm py-2.5 px-5 transition-colors cursor-pointer"
            >
              <GoogleGlyph />
              <span>
                {tab === 'register' ? 'Регистрация через Google' : 'Войти через Google'}
              </span>
            </MotionButton>
                </div>
              </motion.div>
            </div>
          </div>
        )}
      </AnimatePresence>
    </OverlayPortal>
  );
}
