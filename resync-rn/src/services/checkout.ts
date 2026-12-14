// Buying credits through the simulated checkout. The checkout page opens in the browser, and the web return pages send the
// buyer back to com.resync.app://payment/return|cancelled?session=<id>. The app then asks the server what really happened.
import { getCheckoutApi, WEB_BASE_URL, type Checkout } from './api';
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
