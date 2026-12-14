import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { checkoutLinkOf, checkoutPageUrl, checkoutResultNotice, handleCheckoutLink } from '../src/services/checkout';
import { getCheckoutApi } from '../src/services/api';
import { announceCreditsChanged } from '../src/services/credits';
import { notify } from '../src/services/notify';

jest.mock('../src/services/api', () => ({ WEB_BASE_URL: 'https://resync-web-m.onrender.com', getCheckoutApi: jest.fn() }));
jest.mock('../src/services/credits', () => ({ announceCreditsChanged: jest.fn() }));
jest.mock('../src/services/notify', () => ({ notify: jest.fn() }));

const checkout = (status: string, extra: Record<string, unknown> = {}) => ({
  session_id: 'cs_sim_abc', status, amount: 450, credits: 20, method: 'gcash', created_at: '', expires_at: '', paid_at: null, balance: 25, return_to: 'app', ...extra,
});

beforeEach(() => { jest.clearAllMocks(); });

describe('payment links', () => {
  it('reads the return and cancelled links with their session', () => {
    expect(checkoutLinkOf('com.resync.app://payment/return?session=cs_sim_abc')).toEqual({ kind: 'return', sessionId: 'cs_sim_abc' });
    expect(checkoutLinkOf('com.resync.app://payment/cancelled?session=cs_sim_abc')).toEqual({ kind: 'cancelled', sessionId: 'cs_sim_abc' });
  });

  it('leaves sign-in callbacks and unknown payment paths to other handlers', () => {
    expect(checkoutLinkOf('com.resync.app://auth/callback?code=x')).toBeNull();
    expect(checkoutLinkOf('com.resync.app://payment/other?session=cs_sim_abc')).toBeNull();
    expect(checkoutLinkOf('https://resync-web-m.onrender.com/payment/return?session=cs_sim_abc')).toBeNull();
    expect(checkoutLinkOf('not a url')).toBeNull();
  });

  it('builds the web checkout page that returns to the app', () => {
    expect(checkoutPageUrl('cs_sim_abc')).toBe('https://resync-web-m.onrender.com/pay/cs_sim_abc?return_to=app');
  });
});

describe('checkout result', () => {
  it('says what was added when paid, and that nothing was charged otherwise', () => {
    expect(checkoutResultNotice(checkout('paid') as never)).toEqual({ kind: 'success', title: 'Payment received', message: '20 credits added.' });
    expect(checkoutResultNotice(checkout('paid', { credits: 1 }) as never).message).toBe('1 credit added.');
    expect(checkoutResultNotice(checkout('expired') as never).message).toBe('Nothing was charged. Start a new purchase.');
    expect(checkoutResultNotice(checkout('cancelled') as never).message).toBe('Nothing was charged.');
  });
});

describe('handleCheckoutLink', () => {
  it('reports a cancelled payment without asking the server', async () => {
    await handleCheckoutLink({ kind: 'cancelled', sessionId: 'cs_sim_abc' });
    expect(getCheckoutApi).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith({ kind: 'info', title: 'Payment cancelled', message: 'Nothing was charged.' });
  });

  it('asks the server for a returned payment, refreshes credits and shows the result', async () => {
    jest.mocked(getCheckoutApi).mockResolvedValue(checkout('paid') as never);
    await handleCheckoutLink({ kind: 'return', sessionId: 'cs_sim_abc' });
    expect(getCheckoutApi).toHaveBeenCalledWith('cs_sim_abc');
    expect(announceCreditsChanged).toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith({ kind: 'success', title: 'Payment received', message: '20 credits added.' });
  });

  it('says so when the server cannot be asked', async () => {
    jest.mocked(getCheckoutApi).mockRejectedValue(new Error('offline'));
    await handleCheckoutLink({ kind: 'return', sessionId: 'cs_sim_abc' });
    expect(announceCreditsChanged).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ kind: 'error', title: "Couldn't check your payment" }));
  });
});
