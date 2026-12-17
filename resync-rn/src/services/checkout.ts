// Buying credits through the simulated checkout. The app shows its own Checkout screen and pays through the API. A checkout started
// on the website (or any other way) still returns to the app through com.resync.app://payment/return|cancelled?session=<id>; the app
// then asks the server what really happened.
import { getCheckoutApi, WEB_BASE_URL, type Checkout, type CheckoutMethodId } from './api';
import { announceCreditsChanged } from './credits';
import { notify, type Notice } from './notify';

export const checkoutPageUrl = (sessionId: string) => `${WEB_BASE_URL}/pay/${encodeURIComponent(sessionId)}?return_to=app`;

export interface CheckoutLink { kind: 'return' | 'cancelled'; sessionId: string }

/** The payment link the browser opened, or null for any other link (sign-in callbacks included). */
export function checkoutLinkOf(url: string): CheckoutLink | null {
  try {
    const link = new URL(url);
    if (link.protocol !== 'com.resync.app:' || link.host !== 'payment') return null;
    const kind = link.pathname === '/return' ? 'return' : link.pathname === '/cancelled' ? 'cancelled' : null;
    return kind ? { kind, sessionId: link.searchParams.get('session') ?? '' } : null;
  } catch {
    return null;
  }
}

export const CHECKOUT_METHODS: { id: CheckoutMethodId; label: string }[] = [
  { id: 'gcash', label: 'GCash' },
  { id: 'maya', label: 'Maya' },
  { id: 'card', label: 'Card' },
];

export const checkoutMethodLabel = (id: CheckoutMethodId | null | undefined) =>
  CHECKOUT_METHODS.find((method) => method.id === id)?.label ?? '';

/** Whole seconds until the checkout expires, from the server's expires_at. */
export function secondsLeft(expiresAt: string, now: number): number {
  const end = Date.parse(expiresAt);
  return Number.isNaN(end) ? 0 : Math.max(0, Math.ceil((end - now) / 1000));
}

export const formatCountdown = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Pesos with two decimals and a thousands comma, e.g. ₱1,000.00. */
export const pesos = (amount: number) => `₱${amount.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

const credits = (n: number) => `${n} ${n === 1 ? 'credit' : 'credits'}`;

export function checkoutResultNotice(checkout: Checkout): Notice {
  if (checkout.status === 'paid') return { kind: 'success', title: 'Payment received', message: `${credits(checkout.credits)} added.` };
  if (checkout.status === 'pending') return { kind: 'info', title: 'Payment not confirmed yet', message: 'Your credits show here once the payment is paid.' };
  if (checkout.status === 'expired') return { kind: 'error', title: 'Checkout expired', message: 'Nothing was charged. Start a new purchase.' };
  return { kind: 'error', title: 'Payment not completed', message: 'Nothing was charged.' };
}

export async function handleCheckoutLink(link: CheckoutLink): Promise<void> {
  if (link.kind === 'cancelled') {
    notify({ kind: 'info', title: 'Payment cancelled', message: 'Nothing was charged.' });
    return;
  }
  try {
    const checkout = await getCheckoutApi(link.sessionId);
    announceCreditsChanged();
    notify(checkoutResultNotice(checkout));
  } catch {
    notify({ kind: 'error', title: "Couldn't check your payment", message: 'Try again in a moment.' });
  }
}

/** Where the buyer asks for help. The same address as the website's CONTACT_EMAIL (src/data/legalText.tsx). */
export const SUPPORT_EMAIL = 'resync.uc.edu@gmail.com';
