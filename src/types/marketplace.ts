export interface Category {
  id: string;
  slug: string;
  name: string;
  imageUrl?: string;
  productCount?: number;
}

export interface ProductSpec {
  label: string;
  value: string;
}

export interface Product {
  id: string;
  title: string;
  price: number;
  oldPrice?: number;
  currency: 'UZS';
  categoryId: string;
  categoryName: string;
  imageUrl?: string;
  thumb?: string;
  photos?: string[];
  gallery?: string[];
  description: string;
  specs?: ProductSpec[];
  sellerName: string;
  sellerUid?: string;
  sellerRating?: number;
  stock: number;
  condition?: 'new' | 'used';
  deliveryText?: string;
  createdAt?: string;
  expiresAt?: string;
  is_active?: boolean;
  status?: 'pending' | 'active' | 'unpublished';
  unpublishReason?: string;
  unpublishedAt?: string;
  unpublishedBy?: string;
  hasSellerPhone?: boolean;
}

export interface ProductPhotoDoc {
  id: string;
  url: string;
  order: number;
  sellerUid?: string;
  createdAt?: string;
}

export interface AdminModerationProduct extends Product {
  is_active: false;
  seller_phone: string;
}

export interface AdminMember {
  id: string;
  email: string;
  addedBy: string;
  createdAt?: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export type PaymentMethod = 'cash' | 'card';

export interface OrderItemInput {
  productId: string;
  quantity: number;
}

export interface CreateOrderRequest {
  fullName: string;
  phone: string;
  city: string;
  address: string;
  paymentMethod: PaymentMethod;
  comment?: string;
  items: OrderItemInput[];
}

export interface OrderItemSnapshot {
  productId: string;
  title: string;
  price: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  buyerUid?: string;
  fullName: string;
  phone: string;
  city: string;
  address: string;
  paymentMethod: PaymentMethod;
  comment?: string;
  items: OrderItemSnapshot[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  status: 'confirmed';
  createdAt: string;
}

export type ProductSortOption = 'newest' | 'price_asc' | 'price_desc' | 'popular';

export interface ChatThread {
  id: string;
  participants: string[];
  buyerUid: string;
  buyerName: string;
  sellerUid: string;
  sellerName: string;
  lastProductId: string;
  lastProductTitle: string;
  lastMessage: string;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  senderUid: string;
  senderName: string;
  text: string;
  type: 'order' | 'text';
  orderNumber?: string;
  paymentMethod?: PaymentMethod;
  productTitle?: string;
  createdAt: string;
}
