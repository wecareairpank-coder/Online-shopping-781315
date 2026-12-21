import type { Product } from '../types';

export function hasStockLimit(product: Pick<Product, 'stockQuantity'>): boolean {
  return typeof product.stockQuantity === 'number' && Number.isFinite(product.stockQuantity);
}

export function isOutOfStock(product: Pick<Product, 'stockQuantity'>): boolean {
  return hasStockLimit(product) && (product.stockQuantity as number) <= 0;
}

export function isLowStock(product: Pick<Product, 'stockQuantity'>): boolean {
  return (
    hasStockLimit(product) &&
    (product.stockQuantity as number) > 0 &&
    (product.stockQuantity as number) <= 5
  );
}

export function getMaxSelectableQuantity(product: Pick<Product, 'stockQuantity'>): number {
  if (!hasStockLimit(product)) return 20;
  return Math.max(0, Math.min(20, Math.floor(product.stockQuantity as number)));
}
