import brandStoreBanner from '../assets/images/brand_store_banner.png';
import heroShowcase from '../assets/images/hero_collection_showcase_1797762349478.jpg';
import imgHeadphones from '../assets/images/product_wireless_headphones_1797762347845.jpg';
import imgPourOver from '../assets/images/product_ceramic_pour_over_1797762350645.jpg';
import imgBackpack from '../assets/images/product_canvas_backpack_1797762350084.jpg';
import imgDeskLamp from '../assets/images/product_desk_lamp_1797762350575.jpg';
import imgKeyboard from '../assets/images/product_mechanical_keyboard_1797762352429.jpg';
import type { Product } from '../types';
import { SEED_PRODUCTS } from './pricing';

export const HERO_POSTER = {
  src: brandStoreBanner,
  alt: "Brand Store Online Shopping — T-Shirts, Pants, Women's Wear, safe & secure payment, fast delivery, India & worldwide",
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

    // Preserve exact saved array order so variantImageIndices / color links stay aligned 1-to-1
    let merged: string[];
    if (cleanImages.length > 0) {
      merged = cleanImages.slice(0, 30);
    } else if (explicitPrimary) {
      merged = [explicitPrimary];
    } else if (fallback) {
      merged = [fallback];
    } else {
      merged = [];
    }

    return {
      ...product,
      imageUrl: merged[0],
      images: merged,
    };
  });
}

export function getProductGallery(product: Product): string[] {
  if (Array.isArray(product.images) && product.images.length > 0) {
    const ordered = product.images
      .map((url) => (typeof url === 'string' ? url.trim() : ''))
      .filter((url) => url.length > 0)
      .slice(0, 30);
    if (ordered.length > 0) {
      return ordered;
    }
  }
  if (product.imageUrl?.trim()) {
    return [product.imageUrl.trim()];
  }
  const fallback = DEFAULT_PRODUCT_IMAGES[product.id];
  return fallback ? [fallback] : [];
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
