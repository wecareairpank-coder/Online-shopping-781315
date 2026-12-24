import type { Product, ProductTargetMarket } from '../types';
import { parseVariantAndSize } from './sizeHelpers';

const COLOR_NAME_MAP: Array<[string, string]> = [
  ['matte black', '#171717'],
  ['jet black', '#0A0A0A'],
  ['black', '#171717'],
  ['graphite', '#374151'],
  ['charcoal', '#36454F'],
  ['slate', '#64748B'],
  ['chalk white', '#F8FAFC'],
  ['off white', '#F5F5F0'],
  ['ivory', '#FFFFF0'],
  ['cream', '#FFFDD0'],
  ['white', '#FFFFFF'],
  ['dark red', '#991B1B'],
  ['maroon', '#800000'],
  ['wine', '#722F37'],
  ['crimson', '#DC143C'],
  ['burgundy', '#800020'],
  ['red', '#DC2626'],
  ['coral', '#FF7F50'],
  ['peach', '#FFDAB9'],
  ['rose', '#F43F5E'],
  ['hot pink', '#EC4899'],
  ['baby pink', '#FBCFE8'],
  ['pink', '#EC4899'],
  ['orange', '#F97316'],
  ['rust', '#B45309'],
  ['amber', '#F59E0B'],
  ['mustard', '#D97706'],
  ['gold', '#D4AF37'],
  ['yellow', '#EAB308'],
  ['olive drab', '#556B2F'],
  ['olive', '#6B8E23'],
  ['forest green', '#166534'],
  ['dark green', '#14532D'],
  ['mint', '#6EE7B7'],
  ['emerald', '#10B981'],
  ['sage', '#9CAF88'],
  ['green', '#16A34A'],
  ['teal', '#0D9488'],
  ['turquoise', '#14B8A6'],
  ['cyan', '#06B6D4'],
  ['sky blue', '#38BDF8'],
  ['sky', '#38BDF8'],
  ['light blue', '#60A5FA'],
  ['royal blue', '#2563EB'],
  ['navy blue', '#1E3A8A'],
  ['navy', '#1E3A8A'],
  ['indigo', '#4F46E5'],
  ['blue', '#2563EB'],
  ['lavender', '#C4B5FD'],
  ['violet', '#7C3AED'],
  ['plum', '#701A75'],
  ['purple', '#9333EA'],
  ['dark brown', '#5C4033'],
  ['coffee', '#6F4E37'],
  ['chocolate', '#7B3F00'],
  ['tan', '#D2B48C'],
  ['sandstone', '#C2B280'],
  ['sand', '#C2B280'],
  ['khaki', '#C3B091'],
  ['beige', '#E5D3B3'],
  ['copper', '#B87333'],
  ['bronze', '#CD7F32'],
  ['clay', '#B66A50'],
  ['brown', '#7C4A2D'],
  ['light grey', '#D1D5DB'],
  ['light gray', '#D1D5DB'],
  ['dark grey', '#4B5563'],
  ['dark gray', '#4B5563'],
  ['silver', '#C0C0C0'],
  ['grey', '#6B7280'],
  ['gray', '#6B7280'],
];

/**
 * Returns a best-effort CSS hex swatch color for common color variant names.
 */
export function getColorHex(variantName: string): string | null {
  const clean = (variantName || '').trim().toLowerCase();
  if (!clean || clean === 'standard') return null;
  for (const [keyword, hex] of COLOR_NAME_MAP) {
    if (clean === keyword || clean.includes(keyword)) {
      return hex;
    }
  }
  return null;
}

export function isLightSwatchHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 200;
}

export function parseColorVariants(variantsText: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of (variantsText || '').split(',')) {
    const clean = raw.trim().slice(0, 40);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 20) break;
  }
  return out;
}

/**
 * Cleans variantImageIndex so only valid current variants pointing to valid photo indices remain.
 */
export function sanitizeVariantImageIndex(
  raw: Record<string, unknown> | undefined,
  variants: string[],
  imagesLength: number
): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || imagesLength <= 0) {
    return undefined;
  }
  const variantSet = new Set(variants);
  const out: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!variantSet.has(key)) continue;
    const idx = typeof val === 'number' ? Math.floor(val) : Number.NaN;
    if (Number.isFinite(idx) && idx >= 0 && idx < imagesLength) {
      out[key] = idx;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Cleans variantImageIndices so each color holds unique valid indices pointing into the images array.
 */
export function sanitizeVariantImageIndices(
  raw: Record<string, unknown> | undefined,
  variants: string[],
  imagesLength: number
): Record<string, number[]> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || imagesLength <= 0) {
    return undefined;
  }
  const variantSet = new Set(variants);
  const out: Record<string, number[]> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!variantSet.has(key)) continue;
    const arr = Array.isArray(val) ? val : typeof val === 'number' ? [val] : [];
    const seen = new Set<number>();
    const clean: number[] = [];
    for (const item of arr) {
      const idx = typeof item === 'number' ? Math.floor(item) : Number.NaN;
      if (Number.isFinite(idx) && idx >= 0 && idx < imagesLength && !seen.has(idx)) {
        seen.add(idx);
        clean.push(idx);
      }
      if (clean.length >= 15) break;
    }
    if (clean.length > 0) {
      out[key] = clean;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Resolves ALL photo gallery indices linked to a product color/variant.
 * Falls back cleanly to legacy single `variantImageIndex` when `variantImageIndices` is absent.
 */
export function getVariantImageIndices(
  product: Pick<Product, 'variantImageIndices' | 'variantImageIndex' | 'images' | 'imageUrl'>,
  variant: string
): number[] {
  const maxLen =
    Array.isArray(product.images) && product.images.length > 0
      ? product.images.length
      : product.imageUrl
        ? 1
        : 0;
  if (maxLen <= 0) return [];

  const targetLower = variant.trim().toLowerCase();
  const multiMap = product.variantImageIndices;
  if (multiMap && typeof multiMap === 'object') {
    let raw = multiMap[variant];
    if (!Array.isArray(raw)) {
      const matchedKey = Object.keys(multiMap).find((k) => k.trim().toLowerCase() === targetLower);
      if (matchedKey) raw = multiMap[matchedKey];
    }
    if (Array.isArray(raw)) {
      const seen = new Set<number>();
      const valid: number[] = [];
      for (const item of raw) {
        if (typeof item === 'number' && Number.isFinite(item)) {
          const idx = Math.floor(item);
          if (idx >= 0 && idx < maxLen && !seen.has(idx)) {
            seen.add(idx);
            valid.push(idx);
          }
        }
      }
      if (valid.length > 0) return valid;
    }
  }

  const singleIdx = getVariantImageIndex(product, variant);
  return singleIdx !== null ? [singleIdx] : [];
}

/**
 * Resolves the primary photo gallery index linked to a product color/variant.
 */
export function getVariantImageIndex(
  product: Pick<Product, 'variantImageIndex' | 'variantImageIndices' | 'images' | 'imageUrl'>,
  variant: string
): number | null {
  const maxLen =
    Array.isArray(product.images) && product.images.length > 0
      ? product.images.length
      : product.imageUrl
        ? 1
        : 0;
  if (maxLen <= 0) return null;

  const targetLower = variant.trim().toLowerCase();
  const multiMap = product.variantImageIndices;
  if (multiMap && typeof multiMap === 'object') {
    let arr = multiMap[variant];
    if (!Array.isArray(arr)) {
      const matchedKey = Object.keys(multiMap).find((k) => k.trim().toLowerCase() === targetLower);
      if (matchedKey) arr = multiMap[matchedKey];
    }
    if (Array.isArray(arr) && arr.length > 0) {
      const idx = Math.floor(Number(arr[0]));
      if (Number.isFinite(idx) && idx >= 0 && idx < maxLen) return idx;
    }
  }

  const map = product.variantImageIndex;
  if (!map || typeof map !== 'object') return null;
  let raw = map[variant];
  if (typeof raw !== 'number') {
    const matchedKey = Object.keys(map).find((k) => k.trim().toLowerCase() === targetLower);
    if (matchedKey) raw = map[matchedKey];
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const idx = Math.floor(raw);
    if (idx >= 0 && idx < maxLen) return idx;
  }
  return null;
}

/**
 * Resolves the best thumbnail image URL for a given product + ordered variant (handles "Color · Size M").
 */
export function getVariantThumbnailUrl(
  product: Pick<Product, 'variantImageIndices' | 'variantImageIndex' | 'images' | 'imageUrl'> | undefined,
  variant?: string
): string | undefined {
  if (!product) return undefined;
  const images =
    Array.isArray(product.images) && product.images.length > 0
      ? product.images.filter((src): src is string => typeof src === 'string' && src.trim().length > 0)
      : product.imageUrl && product.imageUrl.trim()
        ? [product.imageUrl.trim()]
        : [];
  if (images.length === 0) return undefined;
  if (variant) {
    const { baseVariant } = parseVariantAndSize(variant);
    const indices = getVariantImageIndices(product, baseVariant);
    if (indices.length > 0 && images[indices[0]]) {
      return images[indices[0]];
    }
  }
  return images[0];
}

export interface DeliveryEstimate {
  days: number;
  isInternational: boolean;
  isDigital: boolean;
  label: string;
  shortLabel: string;
  estimatedDateLabel: string;
}

function formatFutureDate(daysFromBase: number, baseDate?: Date | string): string {
  const d = baseDate ? new Date(baseDate) : new Date();
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + daysFromBase);
    return fallback.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }
  d.setDate(d.getDate() + daysFromBase);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Delivery SLA rule:
 * - Digital gift cards: instant email delivery (0 days)
 * - International products or orders shipped outside India: within 29 days
 * - Indian physical products shipped inside India: within 7 days
 */
export function getDeliveryEstimate(
  target: { targetMarket?: ProductTargetMarket; isDigital?: boolean },
  countryCode?: string,
  baseDate?: Date | string
): DeliveryEstimate {
  if (target.isDigital) {
    return {
      days: 0,
      isInternational: false,
      isDigital: true,
      label: 'Instant email delivery',
      shortLabel: 'Instant delivery',
      estimatedDateLabel: 'Instant',
    };
  }

  const isIndia = (countryCode || 'IN').trim().toUpperCase() === 'IN';
  const isInternational = !isIndia || target.targetMarket === 'international';

  if (isInternational) {
    return {
      days: 29,
      isInternational: true,
      isDigital: false,
      label: 'Delivery within 29 days',
      shortLabel: 'Within 29 days',
      estimatedDateLabel: formatFutureDate(29, baseDate),
    };
  }

  return {
    days: 7,
    isInternational: false,
    isDigital: false,
    label: 'Delivery within 7 days',
    shortLabel: 'Within 7 days',
    estimatedDateLabel: formatFutureDate(7, baseDate),
  };
}

export function getCartDeliveryEstimate(
  items: Array<{ productId: string }>,
  catalog: Product[],
  countryCode?: string
): DeliveryEstimate {
  const matched = items
    .map((i) => catalog.find((p) => p.id === i.productId))
    .filter((p): p is Product => Boolean(p));

  if (matched.length === 0) {
    return getDeliveryEstimate({}, countryCode);
  }
  if (matched.every((p) => p.isDigital && p.category === 'Gift')) {
    return getDeliveryEstimate({ isDigital: true }, countryCode);
  }
  const hasInternational = matched.some((p) => p.targetMarket === 'international');
  return getDeliveryEstimate(
    { targetMarket: hasInternational ? 'international' : 'india', isDigital: false },
    countryCode
  );
}
