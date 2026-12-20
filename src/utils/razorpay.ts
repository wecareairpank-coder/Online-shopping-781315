import { CartItem, CustomerDetails } from '../types';

export interface RazorpayConfigStatus {
  mode: 'live-server' | 'client-only' | 'preview';
  keyId: string | null;
}

export interface RazorpaySuccessPayload {
  razorpay_payment_id: string;
  razorpay_order_id?: string;
  razorpay_signature?: string;
}

interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id?: string;
  prefill: {
    name: string;
    email: string;
    contact: string;
  };
  notes?: Record<string, string>;
  theme?: { color: string };
  handler: (response: RazorpaySuccessPayload) => void;
  modal?: { ondismiss?: () => void };
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, handler: (response: { error?: { description?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayCheckoutOptions) => RazorpayInstance;
  }
}

export function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(true), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export async function fetchRazorpayConfig(): Promise<RazorpayConfigStatus> {
  const staticKeyId = import.meta.env.VITE_RAZORPAY_KEY_ID?.trim() || null;

  try {
    const res = await fetch('./api/razorpay/config', {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await res.json()) as { configured?: boolean; keyId?: string | null };
        if (data.configured && data.keyId) {
          return { mode: 'live-server', keyId: data.keyId };
        }
      }
    }
  } catch {
    // Running on a static host such as GitHub Pages without a backend API
  }

  if (staticKeyId) {
    return { mode: 'client-only', keyId: staticKeyId };
  }

  return { mode: 'preview', keyId: null };
}

export async function createServerRazorpayOrder(
  items: CartItem[],
  customer: CustomerDetails,
  promoCode?: string,
  displayCurrency = 'INR'
): Promise<{
  ok: true;
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  receipt: string;
} | { ok: false; configured: boolean; error: string }> {
  const res = await fetch('./api/razorpay/create-order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items, customer, promoCode: promoCode || '', displayCurrency }),
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return { ok: false, configured: false, error: 'Payment backend is not connected on this host.' };
  }

  const data = (await res.json()) as {
    configured?: boolean;
    keyId?: string;
    orderId?: string;
    amount?: number;
    currency?: string;
    receipt?: string;
    error?: string;
  };

  if (!res.ok || !data.orderId || !data.keyId || typeof data.amount !== 'number') {
    return {
      ok: false,
      configured: Boolean(data.configured),
      error: data.error || 'Could not start Razorpay order.',
    };
  }

  return {
    ok: true,
    keyId: data.keyId,
    orderId: data.orderId,
    amount: data.amount,
    currency: data.currency || 'INR',
    receipt: data.receipt || `SAIDUL-${Date.now()}`,
  };
}

export async function verifyServerRazorpayPayment(payload: RazorpaySuccessPayload): Promise<boolean> {
  const res = await fetch('./api/razorpay/verify-payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) return false;
  const data = (await res.json()) as { verified?: boolean };
  return Boolean(data.verified);
}

export function openRazorpayModal(options: RazorpayCheckoutOptions): void {
  if (!window.Razorpay) {
    throw new Error('Razorpay Checkout SDK failed to load.');
  }
  const instance = new window.Razorpay(options);
  instance.on('payment.failed', (resp) => {
    const desc = resp.error?.description || 'Payment was declined or cancelled.';
    options.modal?.ondismiss?.();
    console.warn('Razorpay payment failed:', desc);
  });
  instance.open();
}
