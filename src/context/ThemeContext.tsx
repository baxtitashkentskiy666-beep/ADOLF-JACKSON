import {doc, onSnapshot, serverTimestamp, setDoc} from 'firebase/firestore';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {db, handleFirestoreError, OperationType} from '../firebase';
import {useAuth} from './AuthContext';

export type ColorMode = 'light' | 'dark';
export type SiteStyle = 'default' | 'winter' | 'halloween' | 'summer' | 'spring';

export interface SiteStyleMeta {
  id: SiteStyle;
  label: string;
  description: string;
  swatches: [string, string, string];
}

export const SITE_STYLES: SiteStyleMeta[] = [
  {
    id: 'default',
    label: 'Обычный',
    description: 'Классический фирменный стиль MyBazar с чистой нейтральной палитрой.',
    swatches: ['#0064D2', '#EFF5FC', '#0F172A'],
  },
  {
    id: 'winter',
    label: 'Зимний',
    description: 'Морозное стекло, холодный градиент, гирлянда и реалистичный снегопад.',
    swatches: ['#0369A1', '#E0F2FE', '#0C2133'],
  },
  {
    id: 'halloween',
    label: 'Хэллоуин',
    description: 'Тёмные сумерки, слои тумана, тёплое свечное свечение и высокая контрастность.',
    swatches: ['#C2410C', '#FB923C', '#16101D'],
  },
  {
    id: 'summer',
    label: 'Летний',
    description: 'Тёплая солнечная палитра, мягкие лучи, боке и золотистая пыльца.',
    swatches: ['#0F766E', '#FEF3C7', '#FAF4E6'],
  },
  {
    id: 'spring',
    label: 'Весенний',
    description: 'Светлый оттенок цветения сакуры, лёгкая дымка и объёмные лепестки.',
    swatches: ['#BE185D', '#FCE7F3', '#FFF5F9'],
  },
];

const COLOR_MODE_KEY = 'mybazar_color_mode';
const SITE_STYLE_KEY = 'mybazar_site_style';

function isValidSiteStyle(value: unknown): value is SiteStyle {
  return (
    value === 'default' ||
    value === 'winter' ||
    value === 'halloween' ||
    value === 'summer' ||
    value === 'spring'
  );
}

interface ThemeContextValue {
  colorMode: ColorMode;
  setColorMode: (mode: ColorMode) => void;
  toggleColorMode: () => void;
  siteStyle: SiteStyle;
  savedSiteStyle: SiteStyle;
  previewStyle: SiteStyle | null;
  setPreviewStyle: (nextStyle: SiteStyle | null) => void;
  isPreviewingStyle: boolean;
  updateSiteStyle: (nextStyle: SiteStyle) => Promise<void>;
  savingSiteStyle: boolean;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export function ThemeProvider({children}: {children: ReactNode}) {
  const {user, isAdmin} = useAuth();

  const [colorMode, setColorModeState] = useState<ColorMode>(() => {
    try {
      const saved = localStorage.getItem(COLOR_MODE_KEY);
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [savedSiteStyle, setSavedSiteStyle] = useState<SiteStyle>(() => {
    try {
      const saved = localStorage.getItem(SITE_STYLE_KEY);
      return isValidSiteStyle(saved) ? saved : 'default';
    } catch {
      return 'default';
    }
  });

  const [previewStyle, setPreviewStyleState] = useState<SiteStyle | null>(null);
  const [savingSiteStyle, setSavingSiteStyle] = useState(false);

  const siteStyle: SiteStyle = previewStyle ?? savedSiteStyle;
  const isPreviewingStyle = previewStyle !== null && previewStyle !== savedSiteStyle;

  const setPreviewStyle = useCallback((nextStyle: SiteStyle | null) => {
    setPreviewStyleState(nextStyle);
  }, []);

  const setColorMode = useCallback((mode: ColorMode) => {
    setColorModeState(mode);
    try {
      localStorage.setItem(COLOR_MODE_KEY, mode);
    } catch {
      // Ignore storage failures
    }
  }, []);

  const toggleColorMode = useCallback(() => {
    setColorMode(colorMode === 'dark' ? 'light' : 'dark');
  }, [colorMode, setColorMode]);

  useEffect(() => {
    const root = document.documentElement;
    const effectiveDark = colorMode === 'dark' || siteStyle === 'halloween';
    if (effectiveDark) {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
  }, [colorMode, siteStyle]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-site-style', siteStyle);
  }, [siteStyle]);

  useEffect(() => {
    try {
      localStorage.setItem(SITE_STYLE_KEY, savedSiteStyle);
    } catch {
      // Ignore storage failures
    }
  }, [savedSiteStyle]);

  useEffect(() => {
    const settingsRef = doc(db, 'settings', 'site');
    const unsubscribe = onSnapshot(
      settingsRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (isValidSiteStyle(data.style)) {
            setSavedSiteStyle(data.style);
          }
        }
      },
      () => {
        // Keep current/cached style if settings document does not exist yet or listener fails
      },
    );
    return unsubscribe;
  }, []);

  const updateSiteStyle = useCallback(
    async (nextStyle: SiteStyle) => {
      if (!user || !isAdmin) {
        throw new Error('Только администратор может изменять стиль сайта');
      }
      setSavingSiteStyle(true);
      const path = 'settings/site';
      try {
        await setDoc(doc(db, 'settings', 'site'), {
          style: nextStyle,
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        });
        setSavedSiteStyle(nextStyle);
        setPreviewStyleState(null);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      } finally {
        setSavingSiteStyle(false);
      }
    },
    [user, isAdmin],
  );

  const value = useMemo(
    () => ({
      colorMode,
      setColorMode,
      toggleColorMode,
      siteStyle,
      savedSiteStyle,
      previewStyle,
      setPreviewStyle,
      isPreviewingStyle,
      updateSiteStyle,
      savingSiteStyle,
    }),
    [
      colorMode,
      setColorMode,
      toggleColorMode,
      siteStyle,
      savedSiteStyle,
      previewStyle,
      setPreviewStyle,
      isPreviewingStyle,
      updateSiteStyle,
      savingSiteStyle,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme должен использоваться внутри ThemeProvider');
  }
  return ctx;
}
