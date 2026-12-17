import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {DEFAULT_CATEGORIES} from '../constants/categories';
import type {Category} from '../types/marketplace';

interface CatalogContextValue {
  categories: Category[];
  categoriesLoading: boolean;
  categoriesError: string | null;
  refreshCategories: () => Promise<void>;
}

const CatalogContext = createContext<CatalogContextValue | null>(null);

const CURATED_CATEGORIES: Category[] = DEFAULT_CATEGORIES.map((cat) => ({
  id: cat.id,
  slug: cat.slug,
  name: cat.name,
  imageUrl: cat.imageUrl,
}));

export function CatalogProvider({children}: {children: ReactNode}) {
  const [categories, setCategories] = useState<Category[]>(CURATED_CATEGORIES);

  const refreshCategories = useCallback(async () => {
    setCategories(CURATED_CATEGORIES);
  }, []);

  const value = useMemo(
    () => ({
      categories,
      categoriesLoading: false,
      categoriesError: null,
      refreshCategories,
    }),
    [categories, refreshCategories],
  );

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}

export function useCatalog(): CatalogContextValue {
  const ctx = useContext(CatalogContext);
  if (!ctx) {
    throw new Error('useCatalog must be used within CatalogProvider');
  }
  return ctx;
}
