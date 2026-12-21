import type { Product, ProductCategory } from '../types';

export const SHOE_SIZE_PRESETS: string[] = [
  'UK 4',
  'UK 5',
  'UK 6',
  'UK 7',
  'UK 8',
  'UK 9',
  'UK 10',
  'UK 11',
  'UK 12',
];

export const DRESS_SIZE_PRESETS: string[] = [
  'XS',
  'S',
  'M',
  'L',
  'XL',
  'XXL',
  '3XL',
  'Free Size',
];

export const DEFAULT_SHOE_SIZES: string[] = ['UK 6', 'UK 7', 'UK 8', 'UK 9', 'UK 10'];
export const DEFAULT_DRESS_SIZES: string[] = ['S', 'M', 'L', 'XL', 'XXL'];

export type SizeGroup = 'shoes' | 'dress' | null;

/**
 * Determines whether a category uses size selection.
 * Electronics strictly NEVER has size selection.
 */
export function getCategorySizeGroup(category: Exclude<ProductCategory, 'All'>): SizeGroup {
  if (category === 'Electronics') return null;
  if (category === 'Shoes') return 'shoes';
  if (category === 'Fashion & Dress') return 'dress';
  return null;
}

export function getSizePresetsForCategory(category: Exclude<ProductCategory, 'All'>): string[] {
  const group = getCategorySizeGroup(category);
  if (group === 'shoes') return SHOE_SIZE_PRESETS;
  if (group === 'dress') return DRESS_SIZE_PRESETS;
  return [];
}

export function getDefaultSizesForCategory(category: Exclude<ProductCategory, 'All'>): string[] {
  const group = getCategorySizeGroup(category);
  if (group === 'shoes') return [...DEFAULT_SHOE_SIZES];
  if (group === 'dress') return [...DEFAULT_DRESS_SIZES];
  return [];
}

export function sanitizeSizes(raw: unknown, category: Exclude<ProductCategory, 'All'>): string[] {
  if (!getCategorySizeGroup(category) || !Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const clean = entry.trim().slice(0, 20);
    if (!clean) continue;
    const key = clean.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
    if (out.length >= 20) break;
  }
  return out;
}

/**
 * Returns selectable sizes for a product on the storefront.
 * Electronics strictly returns an empty list.
 */
export function getProductSizes(product: Pick<Product, 'category' | 'sizes'>): string[] {
  if (!getCategorySizeGroup(product.category)) return [];
  return sanitizeSizes(product.sizes, product.category);
}

const SIZE_SEPARATOR = ' · Size ';

export function formatVariantWithSize(variant: string, size?: string): string {
  const cleanVariant = (variant || 'Standard').trim() || 'Standard';
  const cleanSize = (size || '').trim();
  if (!cleanSize) return cleanVariant;
  if (cleanVariant.toLowerCase() === 'standard') {
    return `Size ${cleanSize}`;
  }
  return `${cleanVariant}${SIZE_SEPARATOR}${cleanSize}`;
}

export function parseVariantAndSize(combined: string): { baseVariant: string; size?: string } {
  const raw = (combined || '').trim();
  if (!raw) return { baseVariant: 'Standard' };
  const sepIdx = raw.indexOf(SIZE_SEPARATOR);
  if (sepIdx !== -1) {
    return {
      baseVariant: raw.slice(0, sepIdx).trim() || 'Standard',
      size: raw.slice(sepIdx + SIZE_SEPARATOR.length).trim() || undefined,
    };
  }
  if (/^Size\s+/i.test(raw)) {
    return {
      baseVariant: 'Standard',
      size: raw.replace(/^Size\s+/i, '').trim() || undefined,
    };
  }
  return { baseVariant: raw };
}
