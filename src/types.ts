export type ProductCategory =
  | 'All'
  | 'Electronics'
  | 'Fashion & Dress'
  | 'Audio'
  | 'Desk'
  | 'Carry'
  | 'Home'
  | 'Beauty'
  | 'Watches'
  | 'Shoes'
  | 'Accessories'
  | 'Toys & Kids'
  | 'Sports'
  | 'Gift'
  | 'Other';
export type RazorpayMethod = 'UPI' | 'Card' | 'Net Banking' | 'Wallet';
export type PaymentMethod = RazorpayMethod | 'COD';
export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED' | 'BDT' | 'CAD' | 'AUD' | 'SGD' | 'SAR';

export interface Product {
  id: string;
  name: string;
  category: Exclude<ProductCategory, 'All'>;
  subtitle: string;
  description: string;
  priceInr: number;
  mrpInr?: number;
  variants: string[];
  sizes?: string[];
  variantPrices?: Record<string, number>;
  specs: Array<{ label: string; value: string }>;
  imageUrl?: string;
  images?: string[];
  imageAlt: string;
  availability: 'In Stock' | 'Limited Run';
  stockQuantity?: number;
  isDigital?: boolean;
}

export interface ProductReview {
  id: string;
  productId: string;
  authorName: string;
  rating: number;
  comment: string;
  userId?: string;
  createdAt: string;
}

export interface ProductStats {
  likeCount: number;
  reviewCount: number;
  avgRating: number;
}

export type PolicyTab = 'privacy' | 'terms' | 'shipping' | 'refund';

export interface StoreSettings {
  storeName: string;
  supportEmail: string;
  supportPhone?: string;
  supportWhatsapp?: string;
  freeShippingThresholdInr: number;
  flatShippingInr: number;
  internationalShippingInr: number;
  freeInternationalShippingThresholdInr: number;
  enabledPaymentMethods: RazorpayMethod[];
  promoCode: string;
  promoDiscountPercent: number;
  codEnabled: boolean;
}

export interface CartItem {
  productId: string;
  variant: string;
  quantity: number;
}

export interface CustomerDetails {
  fullName: string;
  email: string;
  phone: string;
  country: string;
  address: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
}

export type OrderFulfillmentStatus = 'Confirmed' | 'Packed' | 'Shipped' | 'Delivered' | 'Cancelled';

export type ReturnRequestStatus = 'Requested' | 'Approved' | 'Rejected' | 'Refunded';

export interface BankRefundDetails {
  country: string;
  bankAccountHolder: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  upiId?: string;
}

export interface ReturnRequest extends BankRefundDetails {
  requestedAt: string;
  reason: string;
  status: ReturnRequestStatus;
  adminNote?: string;
}

export interface OrderRecord {
  orderNumber: string;
  userId?: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  paymentMethod: PaymentMethod;
  paymentStatus: 'Verified' | 'Preview Paid' | 'COD Pending';
  fulfillmentStatus?: OrderFulfillmentStatus;
  courierName?: string;
  trackingNumber?: string;
  statusNote?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  cancelBankDetails?: BankRefundDetails;
  returnRequest?: ReturnRequest;
  lastEmailedAt?: string;
  lastEmailSubject?: string;
  updatedAt?: string;
  mode: 'live' | 'preview';
  createdAt: string;
  customer: CustomerDetails;
  displayCurrency?: CurrencyCode;
  items: Array<{
    productId: string;
    name: string;
    variant: string;
    unitPriceInr: number;
    quantity: number;
    lineTotalInr: number;
  }>;
  subtotalInr: number;
  promoCode?: string;
  discountInr?: number;
  shippingInr: number;
  shippingZone?: 'domestic' | 'international' | 'digital';
  totalInr: number;
}
