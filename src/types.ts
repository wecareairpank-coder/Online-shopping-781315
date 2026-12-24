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
  | 'Other'
  | (string & {});
export type RazorpayMethod = 'UPI' | 'Card' | 'Net Banking' | 'Wallet';
export type PaymentMethod = RazorpayMethod | 'COD';
export type CurrencyCode =
  | 'AED' | 'AFN' | 'ARS' | 'AUD' | 'BDT' | 'BHD' | 'BRL' | 'BTN' | 'CAD' | 'CHF'
  | 'CNY' | 'DKK' | 'DZD' | 'EGP' | 'EUR' | 'GBP' | 'GHS' | 'HKD' | 'IDR' | 'ILS'
  | 'INR' | 'IQD' | 'JOD' | 'JPY' | 'KES' | 'KRW' | 'KWD' | 'LKR' | 'MAD' | 'MVR'
  | 'MXN' | 'MYR' | 'NGN' | 'NOK' | 'NPR' | 'NZD' | 'OMR' | 'PHP' | 'PKR' | 'PLN'
  | 'QAR' | 'RUB' | 'SAR' | 'SEK' | 'SGD' | 'THB' | 'TRY' | 'TWD' | 'UAH' | 'USD'
  | 'VND' | 'ZAR';

export type ProductTargetMarket = 'india' | 'international' | 'both';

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
  variantImageIndex?: Record<string, number>;
  variantImageIndices?: Record<string, number[]>;
  specs: Array<{ label: string; value: string }>;
  imageUrl?: string;
  images?: string[];
  videoUrl?: string;
  imageAlt: string;
  availability: 'In Stock' | 'Limited Run';
  targetMarket?: ProductTargetMarket;
  codAvailable?: boolean;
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
  mediaUrl?: string;
  mediaUrls?: string[];
  mediaType?: 'image' | 'video';
  videoDurationSec?: number;
  rewardCredited?: boolean;
  rewardAmountInr?: number;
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
  referralRewardInr?: number;
  minWithdrawalInr?: number;
  reviewMediaRewardInr?: number;
}

export interface CartItem {
  productId: string;
  variant: string;
  quantity: number;
  resellerId?: string;
  resellerName?: string;
  resellerEmail?: string;
  resellerMarginInr?: number;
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

export interface SavedAddressRecord extends CustomerDetails {
  id: string;
  userId?: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string;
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
  walletUsedInr?: number;
  shippingInr: number;
  shippingZone?: 'domestic' | 'international' | 'digital';
  totalInr: number;
}

export type ReferralStatus = 'Pending' | 'Processing' | 'Completed';

export interface ReferralRecord {
  id: string;
  referrerId: string;
  referrerName: string;
  referrerEmail: string;
  referredUserId: string;
  referredName: string;
  referredEmail: string;
  status: ReferralStatus;
  rewardAmountInr: number;
  orderNumber?: string;
  orderDeliveredAt?: string;
  creditedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WalletRecord {
  userId: string;
  email: string;
  displayName: string;
  balanceInr: number;
  totalEarnedInr: number;
  totalWithdrawnInr: number;
  lastRewardClaimId?: string;
  updatedAt: string;
}

export type WithdrawalStatus = 'Pending' | 'Paid' | 'Rejected';

export interface WithdrawalRequest {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  amountInr: number;
  payoutMethod: 'UPI' | 'Bank';
  payoutDetails: string;
  country?: string;
  bankDetails?: {
    country: string;
    bankAccountHolder: string;
    bankName: string;
    accountNumber: string;
    ifscCode: string;
    upiId?: string;
  };
  status: WithdrawalStatus;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export type StoreNotificationType =
  | 'product'
  | 'product_update'
  | 'settings'
  | 'promo'
  | 'reward'
  | 'announcement';

export interface StoreNotification {
  id: string;
  title: string;
  message: string;
  type: StoreNotificationType;
  targetProductId?: string;
  imageUrl?: string;
  ownerId: string;
  createdAt: string;
}

export type ResellerOrderStatus = 'Pending' | 'Processing' | 'Credited' | 'Cancelled';

export interface ResellerOrderRecord {
  id: string;
  resellerId: string;
  resellerName?: string;
  resellerEmail?: string;
  buyerId: string;
  buyerName?: string;
  orderNumber: string;
  productId: string;
  productName: string;
  variant?: string;
  quantity: number;
  baseUnitPriceInr: number;
  marginPerUnitInr: number;
  totalMarginInr: number;
  status: ResellerOrderStatus;
  orderDeliveredAt?: string;
  eligibleAt?: string;
  creditedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SavedBankDetails {
  country: string;
  bankAccountHolder: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  upiId?: string;
}

export interface UserProfileRecord {
  userId: string;
  displayName: string;
  email: string;
  photoURL?: string;
  country?: string;
  joinedAt: string;
  lastSeenAt: string;
  payoutCountry?: string;
  payoutMethod?: 'UPI' | 'Bank';
  savedUpiId?: string;
  savedBankDetails?: SavedBankDetails;
  resellerBlocked?: boolean;
  resellerBlockedAt?: string;
  resellerBlockReason?: string;
  updatedAt: string;
}

export interface ResellerBlockRecord {
  resellerId: string;
  blocked: boolean;
  reason?: string;
  updatedAt: string;
}

