import type { CurrencyCode, Product, RazorpayMethod, StoreSettings } from '../types';
import { formatVariantWithSize, getProductSizes, parseVariantAndSize } from '../utils/sizeHelpers';

export const CURRENCY_CODE = 'INR' as const;

export const ALL_PAYMENT_METHODS: RazorpayMethod[] = [
  'UPI',
  'Card',
  'Net Banking',
  'Wallet',
];

export interface CurrencyMeta {
  code: CurrencyCode;
  label: string;
  symbol: string;
  locale: string;
  /** Units of this currency per 1 INR (reference display rate). */
  rateFromInr: number;
  decimals: number;
}

export const SUPPORTED_CURRENCIES: CurrencyMeta[] = [
  { code: 'INR', label: 'INR (₹)', symbol: '₹', locale: 'en-IN', rateFromInr: 1, decimals: 0 },
  { code: 'USD', label: 'USD ($)', symbol: '$', locale: 'en-US', rateFromInr: 0.0119, decimals: 2 },
  { code: 'BDT', label: 'BDT (৳)', symbol: '৳', locale: 'en-BD', rateFromInr: 1.43, decimals: 0 },
  { code: 'GBP', label: 'GBP (£)', symbol: '£', locale: 'en-GB', rateFromInr: 0.0094, decimals: 2 },
  { code: 'EUR', label: 'EUR (€)', symbol: '€', locale: 'en-IE', rateFromInr: 0.011, decimals: 2 },
  { code: 'AED', label: 'AED', symbol: 'AED', locale: 'en-AE', rateFromInr: 0.0437, decimals: 2 },
  { code: 'SAR', label: 'SAR', symbol: 'SAR', locale: 'en-SA', rateFromInr: 0.0447, decimals: 2 },
  { code: 'CAD', label: 'CAD ($)', symbol: 'CA$', locale: 'en-CA', rateFromInr: 0.0165, decimals: 2 },
  { code: 'AUD', label: 'AUD ($)', symbol: 'A$', locale: 'en-AU', rateFromInr: 0.0182, decimals: 2 },
  { code: 'SGD', label: 'SGD ($)', symbol: 'S$', locale: 'en-SG', rateFromInr: 0.016, decimals: 2 },
];

export interface CountryOption {
  code: string;
  name: string;
  dialCode: string;
  currency: CurrencyCode;
}

export const COUNTRIES: CountryOption[] = [
  { code: 'IN', name: 'India', dialCode: '+91', currency: 'INR' },
  { code: 'BD', name: 'Bangladesh', dialCode: '+880', currency: 'BDT' },
  { code: 'US', name: 'United States', dialCode: '+1', currency: 'USD' },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44', currency: 'GBP' },
  { code: 'AE', name: 'United Arab Emirates', dialCode: '+971', currency: 'AED' },
  { code: 'SA', name: 'Saudi Arabia', dialCode: '+966', currency: 'SAR' },
  { code: 'CA', name: 'Canada', dialCode: '+1', currency: 'CAD' },
  { code: 'AU', name: 'Australia', dialCode: '+61', currency: 'AUD' },
  { code: 'SG', name: 'Singapore', dialCode: '+65', currency: 'SGD' },
  { code: 'DE', name: 'Germany', dialCode: '+49', currency: 'EUR' },
  { code: 'FR', name: 'France', dialCode: '+33', currency: 'EUR' },
  { code: 'IT', name: 'Italy', dialCode: '+39', currency: 'EUR' },
  { code: 'ES', name: 'Spain', dialCode: '+34', currency: 'EUR' },
  { code: 'NL', name: 'Netherlands', dialCode: '+31', currency: 'EUR' },
  { code: 'QA', name: 'Qatar', dialCode: '+974', currency: 'USD' },
  { code: 'KW', name: 'Kuwait', dialCode: '+965', currency: 'USD' },
  { code: 'OM', name: 'Oman', dialCode: '+968', currency: 'USD' },
  { code: 'BH', name: 'Bahrain', dialCode: '+973', currency: 'USD' },
  { code: 'MY', name: 'Malaysia', dialCode: '+60', currency: 'USD' },
  { code: 'JP', name: 'Japan', dialCode: '+81', currency: 'USD' },
  { code: 'KR', name: 'South Korea', dialCode: '+82', currency: 'USD' },
  { code: 'NZ', name: 'New Zealand', dialCode: '+64', currency: 'AUD' },
  { code: 'ZA', name: 'South Africa', dialCode: '+27', currency: 'USD' },
  { code: 'NP', name: 'Nepal', dialCode: '+977', currency: 'INR' },
  { code: 'LK', name: 'Sri Lanka', dialCode: '+94', currency: 'USD' },
  { code: 'PK', name: 'Pakistan', dialCode: '+92', currency: 'USD' },
  { code: 'ID', name: 'Indonesia', dialCode: '+62', currency: 'USD' },
  { code: 'PH', name: 'Philippines', dialCode: '+63', currency: 'USD' },
  { code: 'TH', name: 'Thailand', dialCode: '+66', currency: 'USD' },
  { code: 'TR', name: 'Turkey', dialCode: '+90', currency: 'USD' },
  { code: 'BR', name: 'Brazil', dialCode: '+55', currency: 'USD' },
  { code: 'MX', name: 'Mexico', dialCode: '+52', currency: 'USD' },
  { code: 'NG', name: 'Nigeria', dialCode: '+234', currency: 'USD' },
  { code: 'KE', name: 'Kenya', dialCode: '+254', currency: 'USD' },
  { code: 'EG', name: 'Egypt', dialCode: '+20', currency: 'USD' },
  { code: 'OTHER', name: 'Other Country (Worldwide)', dialCode: '+', currency: 'USD' },
];

export function getCurrencyMeta(code: CurrencyCode = 'INR'): CurrencyMeta {
  return SUPPORTED_CURRENCIES.find((c) => c.code === code) || SUPPORTED_CURRENCIES[0];
}

export function getCountryByCode(code?: string): CountryOption {
  const upper = (code || 'IN').toUpperCase();
  return COUNTRIES.find((c) => c.code === upper) || COUNTRIES[0];
}

export function formatMoney(amountInr: number, currency: CurrencyCode = 'INR'): string {
  const meta = getCurrencyMeta(currency);
  const safeInr = Number.isFinite(amountInr) ? amountInr : 0;
  const converted = currency === 'INR' ? safeInr : safeInr * meta.rateFromInr;
  try {
    return new Intl.NumberFormat(meta.locale, {
      style: 'currency',
      currency: meta.code,
      minimumFractionDigits: meta.decimals,
      maximumFractionDigits: meta.decimals,
    }).format(converted);
  } catch {
    const rounded = meta.decimals > 0 ? converted.toFixed(meta.decimals) : String(Math.round(converted));
    return `${meta.symbol} ${rounded}`;
  }
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'Brand Store',
  supportEmail: 'saidull8011003074@gmail.com',
  supportPhone: '+91 80110 03074',
  supportWhatsapp: '918011003074',
  freeShippingThresholdInr: 1999,
  flatShippingInr: 99,
  internationalShippingInr: 999,
  freeInternationalShippingThresholdInr: 7999,
  enabledPaymentMethods: [...ALL_PAYMENT_METHODS],
  promoCode: 'SAIDUL10',
  promoDiscountPercent: 10,
  codEnabled: true,
  referralRewardInr: 50,
  minWithdrawalInr: 50,
  reviewMediaRewardInr: 10,
};

export interface OrderItemInput {
  productId: string;
  variant: string;
  quantity: number;
}

export const SEED_PRODUCTS: Product[] = [
  {
    id: 'kora-anc-01',
    name: 'Monolith ANC Headphones',
    category: 'Audio',
    subtitle: 'Active noise cancellation · 42h battery',
    description:
      'Over-ear wireless headphones tuned for balanced everyday listening, featuring soft memory-foam ear cushions, multipoint Bluetooth 5.3, and fast USB-C charging.',
    priceInr: 4990,
    mrpInr: 6990,
    variants: ['Matte Slate', 'Sandstone', 'Graphite'],
    specs: [
      { label: 'Driver', value: '40 mm neodymium' },
      { label: 'Playback', value: '42 hrs (ANC on)' },
      { label: 'Charging', value: 'USB-C fast charge' },
      { label: 'Weight', value: '254 g' },
    ],
    imageAlt: 'Monolith ANC wireless headphones on neutral studio backdrop',
    availability: 'In Stock',
  },
  {
    id: 'kora-brew-02',
    name: 'Ceramic Pour-Over Set',
    category: 'Home',
    subtitle: 'Matte stoneware dripper & 500 ml carafe',
    description:
      'Wheel-inspired ribbed ceramic dripper paired with a heat-retaining server designed for clean morning brews. Dishwasher safe and compatible with standard V60 filters.',
    priceInr: 1890,
    mrpInr: 2490,
    variants: ['Warm Clay', 'Chalk White'],
    specs: [
      { label: 'Capacity', value: '500 ml server' },
      { label: 'Material', value: 'High-fire stoneware' },
      { label: 'Filters', value: 'Size 02 cone papers' },
      { label: 'Care', value: 'Dishwasher safe' },
    ],
    imageAlt: 'Ceramic pour-over coffee dripper and carafe set',
    availability: 'In Stock',
  },
  {
    id: 'kora-pack-03',
    name: 'Waxed Canvas Pack 22L',
    category: 'Carry',
    subtitle: 'Weather-resistant commuter daypack',
    description:
      'Structured everyday backpack sewn from water-repellent waxed cotton canvas with a suspended 16-inch laptop sleeve, brass zippers, and breathable back panel.',
    priceInr: 3290,
    mrpInr: 4490,
    variants: ['Charcoal', 'Olive Drab', 'Field Tan'],
    specs: [
      { label: 'Volume', value: '22 litres' },
      { label: 'Laptop Sleeve', value: 'Fits up to 16"' },
      { label: 'Shell', value: '14 oz waxed canvas' },
      { label: 'Hardware', value: 'Solid brass zips' },
    ],
    imageAlt: 'Waxed canvas commuter backpack in studio lighting',
    availability: 'In Stock',
  },
  {
    id: 'kora-lamp-04',
    name: 'Cantilever LED Desk Lamp',
    category: 'Desk',
    subtitle: 'Dimmable warm-to-neutral architectural arm',
    description:
      'Counterbalanced aluminium desk lamp delivering flicker-free CRI 95 illumination with stepless dimming and a weighted steel base for compact workspaces.',
    priceInr: 2290,
    mrpInr: 3190,
    variants: ['Brushed Ink', 'Raw Silver'],
    specs: [
      { label: 'Color Temp', value: '2700K – 5000K' },
      { label: 'Brightness', value: '850 lumens' },
      { label: 'CRI Rating', value: '95+' },
      { label: 'Power', value: '12W adapter included' },
    ],
    imageAlt: 'Minimal cantilever LED desk lamp on desk',
    availability: 'Limited Run',
  },
  {
    id: 'kora-keys-05',
    name: 'Tactile 75 Mechanical Keyboard',
    category: 'Desk',
    subtitle: 'Hot-swappable 75% · Tri-mode wireless',
    description:
      'Gasket-mounted 75% mechanical keyboard with factory-lubed tactile switches, PBT dye-sub keycaps, and seamless switching across Bluetooth, 2.4 GHz, and USB-C.',
    priceInr: 5490,
    mrpInr: 7490,
    variants: ['Tactile Brown', 'Linear Red'],
    specs: [
      { label: 'Layout', value: '75% (82 keys)' },
      { label: 'Connectivity', value: 'BT / 2.4G / USB-C' },
      { label: 'Keycaps', value: 'Doubleshot PBT' },
      { label: 'Battery', value: '4000 mAh' },
    ],
    imageAlt: 'Compact 75% mechanical keyboard with matte keycaps',
    availability: 'In Stock',
  },
  {
    id: 'kora-gift-06',
    name: 'Saidul Digital Gift Card',
    category: 'Gift',
    subtitle: 'Instant email delivery · Zero expiry',
    description:
      'Prepaid digital store credit delivered directly via email right after Razorpay confirmation. Redeemable on any product across Saidul Store with no expiry date.',
    priceInr: 1000,
    variants: ['₹1,000', '₹2,500', '₹5,000'],
    variantPrices: {
      '₹1,000': 1000,
      '₹2,500': 2500,
      '₹5,000': 5000,
    },
    specs: [
      { label: 'Delivery', value: 'Instant via email' },
      { label: 'Validity', value: 'Never expires' },
      { label: 'Usage', value: 'Storewide credit' },
    ],
    imageAlt: 'Saidul Store prepaid digital gift card',
    availability: 'In Stock',
    isDigital: true,
  },
];

export function isSafeImageUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('./uploads/') ||
    trimmed.startsWith('/api/uploads/') ||
    trimmed.startsWith('./api/uploads/') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('./assets/')
  ) {
    return true;
  }
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatInr(amount: number): string {
  return formatMoney(amount, 'INR');
}

export interface ComputedOrderTotals {
  lineItems: Array<{
    productId: string;
    name: string;
    variant: string;
    unitPriceInr: number;
    quantity: number;
    lineTotalInr: number;
    isDigital: boolean;
  }>;
  subtotalInr: number;
  appliedPromoCode: string;
  discountInr: number;
  shippingInr: number;
  shippingZone: 'domestic' | 'international' | 'digital';
  freeShippingThresholdInr: number;
  totalInr: number;
  totalPaise: number;
  allDigital: boolean;
}

export function computeOrderTotals(
  items: OrderItemInput[],
  catalog: Product[],
  settings: StoreSettings,
  promoCodeInput?: string,
  countryCode = 'IN',
  isCod = false
): ComputedOrderTotals {
  const lineItems: ComputedOrderTotals['lineItems'] = [];
  let subtotalInr = 0;

  for (const item of items) {
    const product = catalog.find((p) => p.id === item.productId);
    if (!product) {
      throw new Error(`Product not found: ${item.productId}`);
    }
    const qty = Math.floor(Number(item.quantity));
    if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
      throw new Error(`Invalid quantity for ${product.name}`);
    }
    const parsed = parseVariantAndSize(typeof item.variant === 'string' ? item.variant : '');
    const baseVariant = product.variants.includes(parsed.baseVariant)
      ? parsed.baseVariant
      : product.variants[0] || 'Standard';
    const availableSizes = getProductSizes(product);
    const chosenSize =
      parsed.size && availableSizes.some((s) => s.toUpperCase() === parsed.size!.toUpperCase())
        ? availableSizes.find((s) => s.toUpperCase() === parsed.size!.toUpperCase())
        : undefined;
    const variant = formatVariantWithSize(baseVariant, chosenSize);
    const unitPriceInr =
      product.variantPrices?.[variant] ??
      product.variantPrices?.[baseVariant] ??
      product.priceInr;
    const lineTotalInr = Math.round(unitPriceInr * qty);
    subtotalInr += lineTotalInr;
    lineItems.push({
      productId: product.id,
      name: product.name,
      variant,
      unitPriceInr,
      quantity: qty,
      lineTotalInr,
      isDigital: Boolean(product.isDigital && product.category === 'Gift'),
    });
  }

  if (lineItems.length === 0) {
    throw new Error('Cart is empty.');
  }

  const normalizedInput = (promoCodeInput || '').trim().toUpperCase();
  const configuredCode = (settings.promoCode || '').trim().toUpperCase();
  const pct =
    Number.isFinite(settings.promoDiscountPercent) && settings.promoDiscountPercent > 0
      ? Math.min(80, settings.promoDiscountPercent)
      : 0;

  let appliedPromoCode = '';
  let discountInr = 0;
  // Promo codes are strictly disabled for Cash on Delivery (COD) orders
  if (!isCod && normalizedInput && configuredCode && pct > 0 && normalizedInput === configuredCode) {
    appliedPromoCode = configuredCode;
    discountInr = Math.round((subtotalInr * pct) / 100);
  }

  const discountedSubtotal = Math.max(0, subtotalInr - discountInr);
  const allDigital = lineItems.every((line) => line.isDigital);
  const isDomestic = (countryCode || 'IN').toUpperCase() === 'IN';

  const threshold = isDomestic
    ? Number.isFinite(settings.freeShippingThresholdInr)
      ? Math.max(0, settings.freeShippingThresholdInr)
      : 0
    : Number.isFinite(settings.freeInternationalShippingThresholdInr)
      ? Math.max(0, settings.freeInternationalShippingThresholdInr)
      : 7999;

  const flatShipping = isDomestic
    ? Number.isFinite(settings.flatShippingInr)
      ? Math.max(0, settings.flatShippingInr)
      : 0
    : Number.isFinite(settings.internationalShippingInr)
      ? Math.max(0, settings.internationalShippingInr)
      : 999;

  const shippingZone: ComputedOrderTotals['shippingZone'] = allDigital
    ? 'digital'
    : isDomestic
      ? 'domestic'
      : 'international';

  const shippingInr = allDigital || discountedSubtotal >= threshold ? 0 : flatShipping;
  const totalInr = Math.max(1, Math.round(discountedSubtotal + shippingInr));

  return {
    lineItems,
    subtotalInr,
    appliedPromoCode,
    discountInr,
    shippingInr,
    shippingZone,
    freeShippingThresholdInr: threshold,
    totalInr,
    totalPaise: totalInr * 100,
    allDigital,
  };
}
