import type { Product, RazorpayMethod, StoreSettings } from '../types';

export const CURRENCY_CODE = 'INR' as const;

export const ALL_PAYMENT_METHODS: RazorpayMethod[] = [
  'UPI',
  'Card',
  'Net Banking',
  'Wallet',
];

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'Saidul Store',
  supportEmail: 'support@saidulstore.in',
  supportPhone: '+91 98765 43210',
  supportWhatsapp: '919876543210',
  freeShippingThresholdInr: 1999,
  flatShippingInr: 99,
  enabledPaymentMethods: [...ALL_PAYMENT_METHODS],
  promoCode: 'SAIDUL10',
  promoDiscountPercent: 10,
  codEnabled: false,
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
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('./uploads/')) return true;
  if (trimmed.startsWith('/assets/') || trimmed.startsWith('./assets/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: CURRENCY_CODE,
    maximumFractionDigits: 0,
  }).format(safe);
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
  totalInr: number;
  totalPaise: number;
  allDigital: boolean;
}

export function computeOrderTotals(
  items: OrderItemInput[],
  catalog: Product[],
  settings: StoreSettings,
  promoCodeInput?: string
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
    const variant =
      typeof item.variant === 'string' && product.variants.includes(item.variant)
        ? item.variant
        : product.variants[0] || 'Standard';
    const unitPriceInr = product.variantPrices?.[variant] ?? product.priceInr;
    const lineTotalInr = Math.round(unitPriceInr * qty);
    subtotalInr += lineTotalInr;
    lineItems.push({
      productId: product.id,
      name: product.name,
      variant,
      unitPriceInr,
      quantity: qty,
      lineTotalInr,
      isDigital: Boolean(product.isDigital),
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
  if (normalizedInput && configuredCode && pct > 0 && normalizedInput === configuredCode) {
    appliedPromoCode = configuredCode;
    discountInr = Math.round((subtotalInr * pct) / 100);
  }

  const discountedSubtotal = Math.max(0, subtotalInr - discountInr);
  const allDigital = lineItems.every((line) => line.isDigital);
  const threshold = Number.isFinite(settings.freeShippingThresholdInr)
    ? Math.max(0, settings.freeShippingThresholdInr)
    : 0;
  const flatShipping = Number.isFinite(settings.flatShippingInr)
    ? Math.max(0, settings.flatShippingInr)
    : 0;
  const shippingInr = allDigital || discountedSubtotal >= threshold ? 0 : flatShipping;
  const totalInr = Math.max(1, Math.round(discountedSubtotal + shippingInr));

  return {
    lineItems,
    subtotalInr,
    appliedPromoCode,
    discountInr,
    shippingInr,
    totalInr,
    totalPaise: totalInr * 100,
    allDigital,
  };
}
