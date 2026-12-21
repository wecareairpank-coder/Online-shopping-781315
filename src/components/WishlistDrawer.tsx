import { Heart, Package, ShoppingCart, Trash2, X } from 'lucide-react';
import { formatMoney } from '../catalog/pricing';
import { getProductGallery } from '../catalog/products';
import type { CurrencyCode, Product } from '../types';
import { isOutOfStock } from '../utils/stockHelpers';

interface WishlistDrawerProps {
  open: boolean;
  wishlistIds: string[];
  catalog: Product[];
  currency: CurrencyCode;
  onClose: () => void;
  onSelectProduct: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onRemoveWishlist: (productId: string) => void;
}

export function WishlistDrawer({
  open,
  wishlistIds,
  catalog,
  currency,
  onClose,
  onSelectProduct,
  onAddToCart,
  onRemoveWishlist,
}: WishlistDrawerProps) {
  if (!open) return null;

  const savedProducts = wishlistIds
    .map((id) => catalog.find((p) => p.id === id))
    .filter((p): p is Product => Boolean(p));

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[2px] dark:bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-label="Saved wishlist"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl dark:bg-[#0F0F0F] dark:ring-1 dark:ring-white/10"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-white/10">
          <div className="flex items-center gap-2">
            <Heart className="h-5 w-5 fill-[#E51926] text-[#E51926]" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
              Wishlist ({savedProducts.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wishlist"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#111827] dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          {savedProducts.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <Heart className="h-10 w-10 text-slate-300 dark:text-neutral-700" aria-hidden="true" />
              <p className="mt-3 font-display text-base font-bold text-[#111827] dark:text-white">
                Your wishlist is empty
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
                Tap the heart icon on any product to save it here for later.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {savedProducts.map((product) => {
                const img = getProductGallery(product)[0] || product.imageUrl;
                const soldOut = isOutOfStock(product);
                return (
                  <li
                    key={product.id}
                    className="flex gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 dark:bg-[#171717] dark:ring-white/10"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onSelectProduct(product);
                      }}
                      className="h-20 w-20 shrink-0 cursor-pointer overflow-hidden rounded-lg bg-white dark:bg-[#222222]"
                    >
                      {img ? (
                        <img
                          src={img}
                          alt={product.imageAlt || product.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-slate-400">
                          <Package className="h-6 w-6" />
                        </div>
                      )}
                    </button>

                    <div className="flex min-w-0 flex-1 flex-col justify-between">
                      <div>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectProduct(product);
                          }}
                          className="line-clamp-1 cursor-pointer text-left text-sm font-bold text-[#111827] hover:text-[#0284C7] dark:text-white dark:hover:text-[#29B6F6]"
                        >
                          {product.name}
                        </button>
                        <p className="mt-0.5 font-mono text-xs font-bold text-[#111827] dark:text-neutral-200">
                          {formatMoney(product.priceInr, currency)}
                          {soldOut && (
                            <span className="ml-2 font-sans text-[10px] font-bold text-red-600 dark:text-red-400">
                              Out of Stock
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={soldOut}
                          onClick={() => {
                            onClose();
                            onAddToCart(product);
                          }}
                          className="inline-flex min-h-[32px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#E51926] px-3 text-[11px] font-bold text-white hover:bg-[#C91420] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <ShoppingCart className="h-3 w-3" aria-hidden="true" />
                          <span>{soldOut ? 'Sold Out' : 'Add to Cart'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveWishlist(product.id)}
                          aria-label={`Remove ${product.name} from wishlist`}
                          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white text-slate-500 ring-1 ring-slate-200 hover:bg-red-50 hover:text-red-600 dark:bg-[#222222] dark:text-neutral-400 dark:ring-white/10 dark:hover:bg-[#3A1115] dark:hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
