import { ShieldCheck, RotateCcw, Truck, FileText, X } from 'lucide-react';
import { formatInr } from '../catalog/pricing';
import type { PolicyTab, StoreSettings } from '../types';

interface PolicyModalProps {
  open: boolean;
  activeTab: PolicyTab;
  settings: StoreSettings;
  onChangeTab: (tab: PolicyTab) => void;
  onClose: () => void;
}

const TABS: Array<{ id: PolicyTab; label: string; icon: typeof ShieldCheck }> = [
  { id: 'privacy', label: 'Privacy Policy', icon: ShieldCheck },
  { id: 'terms', label: 'Terms', icon: FileText },
  { id: 'shipping', label: 'Shipping', icon: Truck },
  { id: 'refund', label: 'Return & Refund', icon: RotateCcw },
];

export function PolicyModal({
  open,
  activeTab,
  settings,
  onChangeTab,
  onClose,
}: PolicyModalProps) {
  if (!open) return null;

  const store = settings.storeName || 'Brand Store';
  const email = settings.supportEmail || 'support@brandstore.com';
  const phone = settings.supportPhone || '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-[2px] sm:p-5 dark:bg-black/80"
      role="dialog"
      aria-modal="true"
      aria-label={`${store} store policies`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200 dark:bg-[#121212] dark:ring-white/15"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-white/10">
          <div>
            <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
              {store} Policies
            </h2>
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              Clear shipping, privacy, return, and payment rules
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close policies"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#111827] dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tab strip */}
        <div className="flex gap-1.5 overflow-x-auto border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-white/10 dark:bg-[#0D0D0D]">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#0284C7] text-white dark:bg-[#29B6F6] dark:text-black'
                    : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-[#1A1A1A] dark:text-neutral-300 dark:ring-white/10 dark:hover:bg-[#262626]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="overflow-y-auto px-5 py-5 text-sm leading-relaxed text-slate-700 sm:px-6 dark:text-neutral-300">
          {activeTab === 'privacy' && (
            <div className="space-y-4">
              <h3 className="font-display text-base font-bold text-[#111827] dark:text-white">
                Privacy Policy
              </h3>
              <p>
                {store} respects your privacy and collects only the information needed to fulfill
                your order and provide customer support (name, email, phone number, and full
                delivery address).
              </p>
              <ul className="list-disc space-y-1.5 pl-5 text-xs sm:text-sm">
                <li>
                  <strong>Payment Security:</strong> Online payments are processed securely through
                  Razorpay. We never store your full card number, CVV, or UPI PIN.
                </li>
                <li>
                  <strong>Refund Bank Details:</strong> Bank details submitted during a prepaid
                  cancellation or 6-day return are restricted strictly to processing your refund and
                  are visible only to you and the store admin.
                </li>
                <li>
                  <strong>No Data Selling:</strong> We never sell or share your personal contact
                  information with third-party advertisers.
                </li>
                <li>
                  <strong>Contact:</strong> For privacy requests or data removal, email{' '}
                  <strong>{email}</strong>
                  {phone ? ` or call ${phone}` : ''}.
                </li>
              </ul>
            </div>
          )}

          {activeTab === 'terms' && (
            <div className="space-y-4">
              <h3 className="font-display text-base font-bold text-[#111827] dark:text-white">
                Terms &amp; Conditions
              </h3>
              <p>
                By placing an order on {store}, you agree to provide accurate delivery and contact
                information so we can ship your order without delays.
              </p>
              <ul className="list-disc space-y-1.5 pl-5 text-xs sm:text-sm">
                <li>
                  <strong>Pricing &amp; Offers:</strong> All prices are displayed transparently.
                  Promo codes apply only to prepaid online Razorpay orders and cannot be combined
                  with Cash on Delivery (COD).
                </li>
                <li>
                  <strong>Product Availability:</strong> Items marked <em>Out of Stock</em> cannot
                  be ordered until restocked. Orders exceeding remaining stock are prevented.
                </li>
                <li>
                  <strong>Cash on Delivery:</strong> Available only on eligible Indian physical
                  products delivered within India. International products and digital items require
                  prepaid online payment.
                </li>
                <li>
                  <strong>Order Confirmation:</strong> Every order receives a unique Order ID for
                  live tracking and invoice printing.
                </li>
              </ul>
            </div>
          )}

          {activeTab === 'shipping' && (
            <div className="space-y-4">
              <h3 className="font-display text-base font-bold text-[#111827] dark:text-white">
                Shipping &amp; Delivery Policy
              </h3>
              <p>
                We ship orders across India and worldwide destinations using trusted courier
                partners.
              </p>
              <ul className="list-disc space-y-1.5 pl-5 text-xs sm:text-sm">
                <li>
                  <strong>India (Domestic):</strong> Delivered within <strong>7 days</strong>. Standard shipping{' '}
                  {formatInr(settings.flatShippingInr)} — FREE on orders above{' '}
                  {formatInr(settings.freeShippingThresholdInr)}.
                </li>
                <li>
                  <strong>International (Worldwide):</strong> Delivered within <strong>29 days</strong>. Flat shipping{' '}
                  {formatInr(settings.internationalShippingInr)} — FREE on orders above{' '}
                  {formatInr(settings.freeInternationalShippingThresholdInr)}.
                </li>
                <li>
                  <strong>Dispatch Time:</strong> Orders are typically packed and dispatched within
                  1–2 business days. Tracking details are updated in your Orders page.
                </li>
                <li>
                  <strong>Digital Products:</strong> Delivered directly to your email address with
                  zero shipping charges.
                </li>
              </ul>
            </div>
          )}

          {activeTab === 'refund' && (
            <div className="space-y-4">
              <h3 className="font-display text-base font-bold text-[#111827] dark:text-white">
                Cancellation, Return &amp; Refund Policy
              </h3>
              <ul className="list-disc space-y-1.5 pl-5 text-xs sm:text-sm">
                <li>
                  <strong>Cancel Before Packing:</strong> Customers may cancel an order while its
                  status is <em>Confirmed</em>. Once an order is <em>Packed</em>, cancellation is
                  automatically disabled.
                </li>
                <li>
                  <strong>Prepaid Cancellation Refunds:</strong> For online-paid orders, valid
                  country-specific bank account details are required when cancelling so we can
                  refund your amount accurately.
                </li>
                <li>
                  <strong>6-Day Return Window:</strong> Physical products may be returned within{' '}
                  <strong>6 days of delivery</strong> by submitting a return request and valid
                  country-specific bank refund details in the Orders page. After 6 days, the return
                  option automatically closes.
                </li>
                <li>
                  <strong>Refund Processing:</strong> Approved refunds are transferred directly to
                  the verified bank account provided in your request. Support:{' '}
                  <strong>{email}</strong>
                  {phone ? ` · ${phone}` : ''}.
                </li>
              </ul>
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-white/10 dark:bg-[#0D0D0D]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] cursor-pointer rounded-full bg-[#111827] px-5 py-1.5 text-xs font-semibold text-white hover:bg-[#0284C7] dark:bg-white dark:text-black dark:hover:bg-[#29B6F6]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
