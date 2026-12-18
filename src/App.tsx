import {MotionConfig} from 'motion/react';
import {useEffect} from 'react';
import {BrowserRouter, Route, Routes, useLocation} from 'react-router-dom';
import {AuthModal} from './components/AuthModal';
import {ErrorBoundary} from './components/ErrorBoundary';
import {Footer} from './components/Footer';
import {Header} from './components/Header';
import {MobileBottomNav} from './components/MobileBottomNav';
import {NetworkStatusBanner} from './components/NetworkStatusBanner';
import {SeasonEffects} from './components/SeasonEffects';
import {SplashOverlay} from './components/SplashOverlay';
import {AuthProvider, useAuth, type AuthModalTab} from './context/AuthContext';
import {CartProvider} from './context/CartContext';
import {CatalogProvider} from './context/CatalogContext';
import {FavoritesProvider} from './context/FavoritesContext';
import {ThemeProvider} from './context/ThemeContext';
import {AboutPage} from './pages/AboutPage';
import {AdminPage} from './pages/AdminPage';
import {CartPage} from './pages/CartPage';
import {CatalogPage} from './pages/CatalogPage';
import {ChatPage} from './pages/ChatPage';
import {CheckoutPage} from './pages/CheckoutPage';
import {FavoritesPage} from './pages/FavoritesPage';
import {HomePage} from './pages/HomePage';
import {MyListingsPage} from './pages/MyListingsPage';
import {ProductDetailPage} from './pages/ProductDetailPage';
import {SellPage} from './pages/SellPage';
import {TelegramWebAppPage} from './pages/TelegramWebAppPage';

function ScrollToTop() {
  const {pathname, hash} = useLocation();
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
      document.body.style.paddingRight = '';
    }
    if (hash) {
      const el = document.getElementById(hash.slice(1));
      if (el) {
        el.scrollIntoView({behavior: 'smooth'});
        return;
      }
    }
    window.scrollTo({top: 0, behavior: 'auto'});
  }, [pathname, hash]);
  return null;
}

function AuthEntryPage({tab}: {tab: AuthModalTab}) {
  const {user, authReady, openAuthModal} = useAuth();
  useEffect(() => {
    if (authReady && !user) {
      openAuthModal(tab);
    }
  }, [authReady, user, tab, openAuthModal]);
  return <HomePage />;
}

function AppShell() {
  const {pathname} = useLocation();
  const isTelegramWebApp = pathname === '/tg-app' || pathname === '/tg-app/';

  if (isTelegramWebApp) {
    return (
      <>
        <ScrollToTop />
        <AuthModal />
        <TelegramWebAppPage />
      </>
    );
  }

  return (
    <>
      <SplashOverlay />
      <NetworkStatusBanner />
      <ScrollToTop />
      <div className="relative min-h-screen flex flex-col season-page-bg text-slate-900 dark:text-slate-100">
        <SeasonEffects />
        <Header />
        <AuthModal />
        <main className="relative z-[var(--z-content)] flex-1 flex flex-col">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/catalog" element={<CatalogPage />} />
            <Route path="/product/:id" element={<ProductDetailPage />} />
            <Route path="/favorites" element={<FavoritesPage />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/sell" element={<SellPage />} />
            <Route path="/my-listings" element={<MyListingsPage />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/register" element={<AuthEntryPage tab="register" />} />
            <Route path="/signup" element={<AuthEntryPage tab="register" />} />
            <Route path="/login" element={<AuthEntryPage tab="login" />} />
            <Route path="/signin" element={<AuthEntryPage tab="login" />} />
            <Route path="*" element={<HomePage />} />
          </Routes>
        </main>
        <Footer />
        <MobileBottomNav />
      </div>
    </>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <BrowserRouter>
          <AuthProvider>
            <ThemeProvider>
              <CatalogProvider>
                <FavoritesProvider>
                  <CartProvider>
                    <AppShell />
                  </CartProvider>
                </FavoritesProvider>
              </CatalogProvider>
            </ThemeProvider>
          </AuthProvider>
        </BrowserRouter>
      </ErrorBoundary>
    </MotionConfig>
  );
}
