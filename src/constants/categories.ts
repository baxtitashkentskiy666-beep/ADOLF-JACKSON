import type {Category} from '../types/marketplace';

export interface MarketplaceCategoryMeta extends Category {
  subtitle: string;
  iconKey:
    | 'electronics'
    | 'kids'
    | 'fashion'
    | 'home'
    | 'appliances'
    | 'beauty'
    | 'sports'
    | 'auto'
    | 'other';
}

export const DEFAULT_CATEGORIES: MarketplaceCategoryMeta[] = [
  {
    id: 'electronics',
    slug: 'electronics',
    name: 'Электроника',
    subtitle: 'Смартфоны, ноутбуки, гаджеты',
    iconKey: 'electronics',
  },
  {
    id: 'kids',
    slug: 'kids',
    name: 'Детские товары',
    subtitle: 'Игрушки, коляски, одежда',
    iconKey: 'kids',
  },
  {
    id: 'fashion',
    slug: 'fashion',
    name: 'Одежда и обувь',
    subtitle: 'Повседневный стиль и спорт',
    iconKey: 'fashion',
  },
  {
    id: 'home',
    slug: 'home',
    name: 'Дом и мебель',
    subtitle: 'Интерьер, текстиль, уют',
    iconKey: 'home',
  },
  {
    id: 'appliances',
    slug: 'appliances',
    name: 'Бытовая техника',
    subtitle: 'Для кухни, уборки и климата',
    iconKey: 'appliances',
  },
  {
    id: 'beauty',
    slug: 'beauty',
    name: 'Красота и уход',
    subtitle: 'Косметика, парфюмерия, уход',
    iconKey: 'beauty',
  },
  {
    id: 'sports',
    slug: 'sports',
    name: 'Спорт и отдых',
    subtitle: 'Тренажёры, туризм, велосипеды',
    iconKey: 'sports',
  },
  {
    id: 'auto',
    slug: 'auto',
    name: 'Автотовары',
    subtitle: 'Аксессуары, шины, уход за авто',
    iconKey: 'auto',
  },
  {
    id: 'other',
    slug: 'other',
    name: 'Прочее',
    subtitle: 'Разные товары и находки',
    iconKey: 'other',
  },
];
