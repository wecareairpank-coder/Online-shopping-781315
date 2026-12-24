import { formatMoney } from '../catalog/pricing';
import type { CurrencyCode, Product } from '../types';

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/** Unlock Web Audio context on a user gesture so chimes can play on new arrivals. */
export function unlockNotificationAudio(): void {
  getAudioContext();
}

/** Play a clean, pleasant 2-tone notification chime using Web Audio API. */
export function playNotificationChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(880, now);
    gain1.gain.setValueAtTime(0.0001, now);
    gain1.gain.exponentialRampToValueAtTime(0.18, now + 0.02);
    gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.3);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(1174.66, now + 0.14);
    gain2.gain.setValueAtTime(0.0001, now + 0.14);
    gain2.gain.exponentialRampToValueAtTime(0.2, now + 0.16);
    gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.14);
    osc2.stop(now + 0.55);
  } catch {
    // Ignore autoplay or audio hardware errors silently
  }
}

/** Play an upbeat, pleasant ascending chime when an order is placed successfully. */
export function playOrderSuccessSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const notes = [
      { freq: 523.25, start: 0, dur: 0.22, peak: 0.16, type: 'sine' as OscillatorType },
      { freq: 659.25, start: 0.09, dur: 0.24, peak: 0.18, type: 'sine' as OscillatorType },
      { freq: 783.99, start: 0.18, dur: 0.28, peak: 0.2, type: 'triangle' as OscillatorType },
      { freq: 1046.5, start: 0.28, dur: 0.5, peak: 0.22, type: 'triangle' as OscillatorType },
    ];
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type;
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(note.peak, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.dur + 0.04);
    }
  } catch {
    // Ignore autoplay or audio hardware errors silently
  }
}

export async function requestProductAlertPermission(): Promise<NotificationPermission | 'unsupported'> {
  unlockNotificationAudio();
  if (!isNotificationSupported()) return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export async function showNewProductNotification(
  product: Product,
  storeName: string,
  currency: CurrencyCode
): Promise<boolean> {
  if (!isNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  const title = `${storeName}: New Product Added!`;
  const priceText = formatMoney(product.priceInr, currency);
  const body = `${product.name} · ${priceText} — Tap to view now`;
  const icon = product.imageUrl && product.imageUrl.startsWith('https://') ? product.imageUrl : './pwa-192x192.png';
  const targetUrl = `./?product=${encodeURIComponent(product.id)}`;

  const options: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body,
    icon,
    badge: './pwa-192x192.png',
    tag: `new-product-${product.id}`,
    renotify: true,
    vibrate: [200, 100, 200],
    data: { url: targetUrl },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    }
  } catch {
    // Fallback to window Notification below
  }

  try {
    const notif = new Notification(title, options);
    notif.onclick = () => {
      window.focus();
      window.location.href = targetUrl;
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}

export async function showStoreNotification(
  title: string,
  body: string,
  options?: { icon?: string; tag?: string; url?: string }
): Promise<boolean> {
  if (!isNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }
  const targetUrl = options?.url || './';
  const notifOpts: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body,
    icon: options?.icon || './pwa-192x192.png',
    badge: './pwa-192x192.png',
    tag: options?.tag || `store-update-${Date.now()}`,
    renotify: true,
    vibrate: [180, 90, 180],
    data: { url: targetUrl },
  };
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, notifOpts);
        return true;
      }
    }
  } catch {
    // Fallback below
  }
  try {
    const notif = new Notification(title, notifOpts);
    notif.onclick = () => {
      window.focus();
      window.location.href = targetUrl;
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}

