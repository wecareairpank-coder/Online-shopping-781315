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
  variantPrices?: Record<string, number>;
  specs: Array<{ label: string; value: string }>;
  imageUrl?: string;
  images?: string[];
  imageAlt: string;
  availability: 'In Stock' | 'Limited Run';
  isDigital?: boolean;
}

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
  codEnabled: false;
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

export interface ReturnRequest {
  requestedAt: string;
  reason: string;
  bankAccountHolder: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  upiId?: string;
  status: ReturnRequestStatus;
  adminNote?: string;
}

export interface OrderRecord {
  orderNumber: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  paymentMethod: RazorpayMethod;
  paymentStatus: 'Verified' | 'Preview Paid';
  fulfillmentStatus?: OrderFulfillmentStatus;
  courierName?: string;
  trackingNumber?: string;
  statusNote?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  returnRequest?: ReturnRequest;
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
