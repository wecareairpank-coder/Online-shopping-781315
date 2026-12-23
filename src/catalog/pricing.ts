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
  { code: 'AED', label: 'AED (د.إ)', symbol: 'AED', locale: 'en-AE', rateFromInr: 0.0437, decimals: 2 },
  { code: 'AFN', label: 'AFN (؋)', symbol: 'AFN', locale: 'en-AF', rateFromInr: 0.84, decimals: 0 },
  { code: 'ARS', label: 'ARS ($)', symbol: 'ARS', locale: 'es-AR', rateFromInr: 12.1, decimals: 0 },
  { code: 'AUD', label: 'AUD ($)', symbol: 'A$', locale: 'en-AU', rateFromInr: 0.0182, decimals: 2 },
  { code: 'BDT', label: 'BDT (৳)', symbol: '৳', locale: 'en-BD', rateFromInr: 1.43, decimals: 0 },
  { code: 'BHD', label: 'BHD (.د.ب)', symbol: 'BHD', locale: 'en-BH', rateFromInr: 0.00449, decimals: 3 },
  { code: 'BRL', label: 'BRL (R$)', symbol: 'R$', locale: 'pt-BR', rateFromInr: 0.071, decimals: 2 },
  { code: 'BTN', label: 'BTN (Nu.)', symbol: 'Nu.', locale: 'en-BT', rateFromInr: 1, decimals: 0 },
  { code: 'CAD', label: 'CAD ($)', symbol: 'CA$', locale: 'en-CA', rateFromInr: 0.0165, decimals: 2 },
  { code: 'CHF', label: 'CHF', symbol: 'CHF', locale: 'de-CH', rateFromInr: 0.0105, decimals: 2 },
  { code: 'CNY', label: 'CNY (¥)', symbol: '¥', locale: 'zh-CN', rateFromInr: 0.086, decimals: 2 },
  { code: 'DKK', label: 'DKK (kr)', symbol: 'kr', locale: 'da-DK', rateFromInr: 0.082, decimals: 2 },
  { code: 'DZD', label: 'DZD (د.ج)', symbol: 'DZD', locale: 'fr-DZ', rateFromInr: 1.59, decimals: 0 },
  { code: 'EGP', label: 'EGP (E£)', symbol: 'E£', locale: 'en-EG', rateFromInr: 0.59, decimals: 2 },
  { code: 'EUR', label: 'EUR (€)', symbol: '€', locale: 'en-IE', rateFromInr: 0.011, decimals: 2 },
  { code: 'GBP', label: 'GBP (£)', symbol: '£', locale: 'en-GB', rateFromInr: 0.0094, decimals: 2 },
  { code: 'GHS', label: 'GHS (₵)', symbol: 'GH₵', locale: 'en-GH', rateFromInr: 0.18, decimals: 2 },
  { code: 'HKD', label: 'HKD ($)', symbol: 'HK$', locale: 'en-HK', rateFromInr: 0.0925, decimals: 2 },
  { code: 'IDR', label: 'IDR (Rp)', symbol: 'Rp', locale: 'id-ID', rateFromInr: 189, decimals: 0 },
  { code: 'ILS', label: 'ILS (₪)', symbol: '₪', locale: 'he-IL', rateFromInr: 0.044, decimals: 2 },
  { code: 'INR', label: 'INR (₹)', symbol: '₹', locale: 'en-IN', rateFromInr: 1, decimals: 0 },
  { code: 'IQD', label: 'IQD', symbol: 'IQD', locale: 'ar-IQ', rateFromInr: 15.6, decimals: 0 },
  { code: 'JOD', label: 'JOD', symbol: 'JOD', locale: 'en-JO', rateFromInr: 0.00844, decimals: 3 },
  { code: 'JPY', label: 'JPY (¥)', symbol: '¥', locale: 'ja-JP', rateFromInr: 1.84, decimals: 0 },
  { code: 'KES', label: 'KES (KSh)', symbol: 'KSh', locale: 'en-KE', rateFromInr: 1.54, decimals: 0 },
  { code: 'KRW', label: 'KRW (₩)', symbol: '₩', locale: 'ko-KR', rateFromInr: 16.5, decimals: 0 },
  { code: 'KWD', label: 'KWD (د.ك)', symbol: 'KWD', locale: 'en-KW', rateFromInr: 0.00366, decimals: 3 },
  { code: 'LKR', label: 'LKR (Rs)', symbol: 'Rs', locale: 'en-LK', rateFromInr: 3.55, decimals: 0 },
  { code: 'MAD', label: 'MAD', symbol: 'MAD', locale: 'fr-MA', rateFromInr: 0.119, decimals: 2 },
  { code: 'MVR', label: 'MVR (Rf)', symbol: 'Rf', locale: 'en-MV', rateFromInr: 0.183, decimals: 2 },
  { code: 'MXN', label: 'MXN ($)', symbol: 'MX$', locale: 'es-MX', rateFromInr: 0.24, decimals: 2 },
  { code: 'MYR', label: 'MYR (RM)', symbol: 'RM', locale: 'en-MY', rateFromInr: 0.053, decimals: 2 },
  { code: 'NGN', label: 'NGN (₦)', symbol: '₦', locale: 'en-NG', rateFromInr: 19.6, decimals: 0 },
  { code: 'NOK', label: 'NOK (kr)', symbol: 'kr', locale: 'nb-NO', rateFromInr: 0.131, decimals: 2 },
  { code: 'NPR', label: 'NPR (रु)', symbol: 'NPR', locale: 'en-NP', rateFromInr: 1.6, decimals: 0 },
  { code: 'NZD', label: 'NZD ($)', symbol: 'NZ$', locale: 'en-NZ', rateFromInr: 0.0203, decimals: 2 },
  { code: 'OMR', label: 'OMR (ر.ع.)', symbol: 'OMR', locale: 'en-OM', rateFromInr: 0.00458, decimals: 3 },
  { code: 'PHP', label: 'PHP (₱)', symbol: '₱', locale: 'en-PH', rateFromInr: 0.695, decimals: 2 },
  { code: 'PKR', label: 'PKR (Rs)', symbol: 'PKR', locale: 'en-PK', rateFromInr: 3.31, decimals: 0 },
  { code: 'PLN', label: 'PLN (zł)', symbol: 'zł', locale: 'pl-PL', rateFromInr: 0.048, decimals: 2 },
  { code: 'QAR', label: 'QAR (ر.ق)', symbol: 'QAR', locale: 'en-QA', rateFromInr: 0.0433, decimals: 2 },
  { code: 'RUB', label: 'RUB (₽)', symbol: '₽', locale: 'ru-RU', rateFromInr: 1.19, decimals: 0 },
  { code: 'SAR', label: 'SAR (ر.س)', symbol: 'SAR', locale: 'en-SA', rateFromInr: 0.0447, decimals: 2 },
  { code: 'SEK', label: 'SEK (kr)', symbol: 'kr', locale: 'sv-SE', rateFromInr: 0.128, decimals: 2 },
  { code: 'SGD', label: 'SGD ($)', symbol: 'S$', locale: 'en-SG', rateFromInr: 0.016, decimals: 2 },
  { code: 'THB', label: 'THB (฿)', symbol: '฿', locale: 'th-TH', rateFromInr: 0.41, decimals: 2 },
  { code: 'TRY', label: 'TRY (₺)', symbol: '₺', locale: 'tr-TR', rateFromInr: 0.415, decimals: 2 },
  { code: 'TWD', label: 'TWD (NT$)', symbol: 'NT$', locale: 'zh-TW', rateFromInr: 0.386, decimals: 0 },
  { code: 'UAH', label: 'UAH (₴)', symbol: '₴', locale: 'uk-UA', rateFromInr: 0.495, decimals: 2 },
  { code: 'USD', label: 'USD ($)', symbol: '$', locale: 'en-US', rateFromInr: 0.0119, decimals: 2 },
  { code: 'VND', label: 'VND (₫)', symbol: '₫', locale: 'vi-VN', rateFromInr: 302, decimals: 0 },
  { code: 'ZAR', label: 'ZAR (R)', symbol: 'R', locale: 'en-ZA', rateFromInr: 0.215, decimals: 2 },
];

export interface CountryOption {
  code: string;
  name: string;
  dialCode: string;
  currency: CurrencyCode;
}

export const COUNTRIES: CountryOption[] = [
  { code: 'AF', name: 'Afghanistan', dialCode: '+93', currency: 'AFN' },
  { code: 'DZ', name: 'Algeria', dialCode: '+213', currency: 'DZD' },
  { code: 'AR', name: 'Argentina', dialCode: '+54', currency: 'ARS' },
  { code: 'AU', name: 'Australia', dialCode: '+61', currency: 'AUD' },
  { code: 'AT', name: 'Austria', dialCode: '+43', currency: 'EUR' },
  { code: 'BH', name: 'Bahrain', dialCode: '+973', currency: 'BHD' },
  { code: 'BD', name: 'Bangladesh', dialCode: '+880', currency: 'BDT' },
  { code: 'BE', name: 'Belgium', dialCode: '+32', currency: 'EUR' },
  { code: 'BT', name: 'Bhutan', dialCode: '+975', currency: 'BTN' },
  { code: 'BR', name: 'Brazil', dialCode: '+55', currency: 'BRL' },
  { code: 'CA', name: 'Canada', dialCode: '+1', currency: 'CAD' },
  { code: 'CN', name: 'China', dialCode: '+86', currency: 'CNY' },
  { code: 'DK', name: 'Denmark', dialCode: '+45', currency: 'DKK' },
  { code: 'EG', name: 'Egypt', dialCode: '+20', currency: 'EGP' },
  { code: 'FI', name: 'Finland', dialCode: '+358', currency: 'EUR' },
  { code: 'FR', name: 'France', dialCode: '+33', currency: 'EUR' },
  { code: 'DE', name: 'Germany', dialCode: '+49', currency: 'EUR' },
  { code: 'GH', name: 'Ghana', dialCode: '+233', currency: 'GHS' },
  { code: 'GR', name: 'Greece', dialCode: '+30', currency: 'EUR' },
  { code: 'HK', name: 'Hong Kong', dialCode: '+852', currency: 'HKD' },
  { code: 'IN', name: 'India', dialCode: '+91', currency: 'INR' },
  { code: 'ID', name: 'Indonesia', dialCode: '+62', currency: 'IDR' },
  { code: 'IQ', name: 'Iraq', dialCode: '+964', currency: 'IQD' },
  { code: 'IE', name: 'Ireland', dialCode: '+353', currency: 'EUR' },
  { code: 'IL', name: 'Israel', dialCode: '+972', currency: 'ILS' },
  { code: 'IT', name: 'Italy', dialCode: '+39', currency: 'EUR' },
  { code: 'JP', name: 'Japan', dialCode: '+81', currency: 'JPY' },
  { code: 'JO', name: 'Jordan', dialCode: '+962', currency: 'JOD' },
  { code: 'KE', name: 'Kenya', dialCode: '+254', currency: 'KES' },
  { code: 'KW', name: 'Kuwait', dialCode: '+965', currency: 'KWD' },
  { code: 'MY', name: 'Malaysia', dialCode: '+60', currency: 'MYR' },
  { code: 'MV', name: 'Maldives', dialCode: '+960', currency: 'MVR' },
  { code: 'MX', name: 'Mexico', dialCode: '+52', currency: 'MXN' },
  { code: 'MA', name: 'Morocco', dialCode: '+212', currency: 'MAD' },
  { code: 'NP', name: 'Nepal', dialCode: '+977', currency: 'NPR' },
  { code: 'NL', name: 'Netherlands', dialCode: '+31', currency: 'EUR' },
  { code: 'NZ', name: 'New Zealand', dialCode: '+64', currency: 'NZD' },
  { code: 'NG', name: 'Nigeria', dialCode: '+234', currency: 'NGN' },
  { code: 'NO', name: 'Norway', dialCode: '+47', currency: 'NOK' },
  { code: 'OM', name: 'Oman', dialCode: '+968', currency: 'OMR' },
  { code: 'PK', name: 'Pakistan', dialCode: '+92', currency: 'PKR' },
  { code: 'PH', name: 'Philippines', dialCode: '+63', currency: 'PHP' },
  { code: 'PL', name: 'Poland', dialCode: '+48', currency: 'PLN' },
  { code: 'PT', name: 'Portugal', dialCode: '+351', currency: 'EUR' },
  { code: 'QA', name: 'Qatar', dialCode: '+974', currency: 'QAR' },
  { code: 'RU', name: 'Russia', dialCode: '+7', currency: 'RUB' },
  { code: 'SA', name: 'Saudi Arabia', dialCode: '+966', currency: 'SAR' },
  { code: 'SG', name: 'Singapore', dialCode: '+65', currency: 'SGD' },
  { code: 'ZA', name: 'South Africa', dialCode: '+27', currency: 'ZAR' },
  { code: 'KR', name: 'South Korea', dialCode: '+82', currency: 'KRW' },
  { code: 'ES', name: 'Spain', dialCode: '+34', currency: 'EUR' },
  { code: 'LK', name: 'Sri Lanka', dialCode: '+94', currency: 'LKR' },
  { code: 'SE', name: 'Sweden', dialCode: '+46', currency: 'SEK' },
  { code: 'CH', name: 'Switzerland', dialCode: '+41', currency: 'CHF' },
  { code: 'TW', name: 'Taiwan', dialCode: '+886', currency: 'TWD' },
  { code: 'TH', name: 'Thailand', dialCode: '+66', currency: 'THB' },
  { code: 'TR', name: 'Turkey', dialCode: '+90', currency: 'TRY' },
  { code: 'UA', name: 'Ukraine', dialCode: '+380', currency: 'UAH' },
  { code: 'AE', name: 'United Arab Emirates', dialCode: '+971', currency: 'AED' },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44', currency: 'GBP' },
  { code: 'US', name: 'United States', dialCode: '+1', currency: 'USD' },
  { code: 'VN', name: 'Vietnam', dialCode: '+84', currency: 'VND' },
  { code: 'OTHER', name: 'Other Country (Worldwide)', dialCode: '+', currency: 'USD' },
];

const FX_CACHE_KEY = 'brand_store_fx_rates_inr_v1';
const FX_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let liveRatesFromInr: Record<string, number> = {};

function loadCachedFxRates(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(FX_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { savedAt?: number; rates?: Record<string, number> };
    if (parsed?.rates && typeof parsed.rates === 'object') {
      liveRatesFromInr = parsed.rates;
    }
  } catch {
    // ignore storage errors
  }
}
loadCachedFxRates();

export async function fetchLiveExchangeRates(): Promise<boolean> {
  try {
    const raw = localStorage.getItem(FX_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { savedAt?: number; rates?: Record<string, number> };
      if (parsed.savedAt && Date.now() - parsed.savedAt < FX_CACHE_TTL_MS && parsed.rates) {
        liveRatesFromInr = parsed.rates;
        return false;
      }
    }
  } catch {
    // continue to live fetch
  }

  try {
    const res = await fetch('https://open.er-api.com/v6/latest/INR', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { result?: string; rates?: Record<string, number> };
    if (data.result === 'success' && data.rates && typeof data.rates === 'object') {
      liveRatesFromInr = data.rates;
      try {
        localStorage.setItem(
          FX_CACHE_KEY,
          JSON.stringify({ savedAt: Date.now(), rates: data.rates })
        );
      } catch {
        // ignore storage errors
      }
      return true;
    }
  } catch {
    // Fallback gracefully to bundled reference rates
  }
  return false;
}

export function getCurrencyMeta(code: CurrencyCode = 'INR'): CurrencyMeta {
  return (
    SUPPORTED_CURRENCIES.find((c) => c.code === code) ||
    SUPPORTED_CURRENCIES.find((c) => c.code === 'INR')!
  );
}

export function getCountryByCode(code?: string): CountryOption {
  const upper = (code || 'IN').toUpperCase();
  return (
    COUNTRIES.find((c) => c.code === upper) ||
    COUNTRIES.find((c) => c.code === 'IN') ||
    COUNTRIES[0]
  );
}

export function getRateFromInr(currency: CurrencyCode = 'INR'): number {
  if (currency === 'INR') return 1;
  const live = liveRatesFromInr[currency];
  if (typeof live === 'number' && Number.isFinite(live) && live > 0) {
    return live;
  }
  return getCurrencyMeta(currency).rateFromInr;
}

export function formatMoney(amountInr: number, currency: CurrencyCode = 'INR'): string {
  const meta = getCurrencyMeta(currency);
  const safeInr = Number.isFinite(amountInr) ? amountInr : 0;
  const rate = getRateFromInr(currency);
  const converted = currency === 'INR' ? safeInr : safeInr * rate;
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
  resellerMarginInr?: number;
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
    const baseUnitPriceInr =
      product.variantPrices?.[variant] ??
      product.variantPrices?.[baseVariant] ??
      product.priceInr;
    const rawMargin = Number((item as { resellerMarginInr?: number }).resellerMarginInr);
    const marginInr =
      Number.isFinite(rawMargin) && rawMargin > 0
        ? Math.min(Math.round(rawMargin), 50000)
        : 0;
    const unitPriceInr = baseUnitPriceInr + marginInr;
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

/**
 * Cash on Delivery (COD) is available ONLY for Indian physical products
 * delivered inside India. International products and orders shipped outside
 * India are strictly prepaid (online payment only).
 */
export function isProductCodEligible(
  product: Pick<Product, 'isDigital' | 'category' | 'targetMarket' | 'codAvailable'>,
  countryCode?: string
): boolean {
  const isIndia = (countryCode || 'IN').trim().toUpperCase() === 'IN';
  if (!isIndia) return false;
  if (product.isDigital && product.category === 'Gift') return false;
  if (product.targetMarket === 'international') return false;
  if (product.codAvailable === false) return false;
  return true;
}

export function isCartCodEligible(
  items: OrderItemInput[],
  catalog: Product[],
  codEnabled: boolean,
  countryCode?: string
): boolean {
  if (!codEnabled) return false;
  const isIndia = (countryCode || 'IN').trim().toUpperCase() === 'IN';
  if (!isIndia) return false;
  if (items.length === 0) return false;
  return items.every((item) => {
    const product = catalog.find((p) => p.id === item.productId);
    if (!product) return false;
    return isProductCodEligible(product, countryCode);
  });
}

