import saidulPoster from '../assets/images/saidul_store_poster_1797771302073.jpg';
import heroShowcase from '../assets/images/hero_collection_showcase_1797762349478.jpg';
import imgHeadphones from '../assets/images/product_wireless_headphones_1797762347845.jpg';
import imgPourOver from '../assets/images/product_ceramic_pour_over_1797762350645.jpg';
import imgBackpack from '../assets/images/product_canvas_backpack_1797762350084.jpg';
import imgDeskLamp from '../assets/images/product_desk_lamp_1797762350575.jpg';
import imgKeyboard from '../assets/images/product_mechanical_keyboard_1797762352429.jpg';
import type { Product } from '../types';
import { SEED_PRODUCTS } from './pricing';

export const HERO_POSTER = {
  src: saidulPoster,
  alt: 'Saidul Store poster banner showcasing desk lamp, wireless headphones, waxed canvas backpack, and mechanical keyboard',
};

export const HERO_IMAGE = {
  src: heroShowcase,
  alt: 'Saidul Store everyday carry, desk, and audio essentials showcase',
};

export const DEFAULT_PRODUCT_IMAGES: Record<string, string> = {
  'kora-anc-01': imgHeadphones,
  'kora-brew-02': imgPourOver,
  'kora-pack-03': imgBackpack,
  'kora-lamp-04': imgDeskLamp,
  'kora-keys-05': imgKeyboard,
};

export function hydrateProductImages(products: Product[]): Product[] {
  return products.map((product) => {
    const fallback = DEFAULT_PRODUCT_IMAGES[product.id];
    const cleanImages = Array.isArray(product.images)
      ? product.images
          .map((src) => (typeof src === 'string' ? src.trim() : ''))
          .filter((src) => src.length > 0)
      : [];
    const explicitPrimary = typeof product.imageUrl === 'string' ? product.imageUrl.trim() : '';
    const merged: string[] = [];
    if (explicitPrimary) merged.push(explicitPrimary);
    for (const src of cleanImages) {
      if (!merged.includes(src)) merged.push(src);
    }
    if (merged.length === 0 && fallback) {
      merged.push(fallback);
    }

    return {
      ...product,
      imageUrl: merged[0],
      images: merged.slice(0, 5),
    };
  });
}

export function getProductGallery(product: Product): string[] {
  const list: string[] = [];
  if (product.imageUrl?.trim()) {
    list.push(product.imageUrl.trim());
  }
  if (Array.isArray(product.images)) {
    for (const url of product.images) {
      const clean = typeof url === 'string' ? url.trim() : '';
      if (clean && !list.includes(clean)) {
        list.push(clean);
      }
    }
  }
  const fallback = DEFAULT_PRODUCT_IMAGES[product.id];
  if (list.length === 0 && fallback) {
    list.push(fallback);
  }
  return list.slice(0, 5);
}

export function getDiscountPercent(mrpInr: number | undefined, priceInr: number): number {
  if (!mrpInr || !Number.isFinite(mrpInr) || mrpInr <= priceInr || priceInr <= 0) {
    return 0;
  }
  return Math.round(((mrpInr - priceInr) / mrpInr) * 100);
}

export const PRODUCTS: Product[] = hydrateProductImages(SEED_PRODUCTS);

export function getProductById(catalog: Product[], id: string): Product | undefined {
  return catalog.find((product) => product.id === id);
}

export function getUnitPrice(product: Product, variant: string): number {
  return product.variantPrices?.[variant] ?? product.priceInr;
}
