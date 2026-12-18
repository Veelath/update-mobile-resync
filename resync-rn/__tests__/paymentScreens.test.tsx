import React from 'react';
import { Linking } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CheckoutScreen } from '../src/screens/payment/CheckoutScreen';
import { PaymentSuccessScreen } from '../src/screens/payment/PaymentSuccessScreen';
import { PaymentNotCompletedScreen } from '../src/screens/payment/PaymentNotCompletedScreen';
import { ApiError, cancelCheckoutApi, Checkout, createCheckoutApi, getCheckoutApi, payCheckoutApi } from '../src/services/api';
import { announceCreditsChanged } from '../src/services/credits';
import { formatCountdown, pesos, secondsLeft } from '../src/services/checkout';
import { notify } from '../src/services/notify';

const mockNavigation = { navigate: jest.fn(), replace: jest.fn(), reset: jest.fn(), goBack: jest.fn() };
let mockParams: Record<string, unknown> = {};

jest.mock('react-native-linear-gradient', () => 'Gradient');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: mockParams }),
}));
jest.mock('../src/components/LineIcon', () => ({ LineIcon: () => null }));
jest.mock('../src/components/NoticeHost', () => ({ NoticeHost: () => null }));
jest.mock('../src/services/notify', () => ({ notify: jest.fn() }));
jest.mock('../src/services/credits', () => ({ announceCreditsChanged: jest.fn() }));
jest.mock('../src/services/api', () => {
  class MockApiError extends Error {
    status?: number;
    constructor(status?: number, message = 'Request failed.') {
      super(message);
      this.status = status;
    }
  }
  return {
    ApiError: MockApiError,
    getCheckoutApi: jest.fn(),
    payCheckoutApi: jest.fn(),
    cancelCheckoutApi: jest.fn(),
    createCheckoutApi: jest.fn(),
  };
});

const getApi = jest.mocked(getCheckoutApi);
const payApi = jest.mocked(payCheckoutApi);
const cancelApi = jest.mocked(cancelCheckoutApi);
const createApi = jest.mocked(createCheckoutApi);
const announce = jest.mocked(announceCreditsChanged);
const openUrl = jest.spyOn(Linking, 'openURL');

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const checkout = (extra: Record<string, unknown> = {}) => ({
  session_id: 'cs_sim_abc', status: 'pending', amount: 25, credits: 1, method: null, created_at: '2026-12-17T10:00:00Z',
  expires_at: inMinutes(30), paid_at: null, balance: 5, return_to: 'app', ...extra,
}) as Checkout;

const mounted: ReactTestRenderer[] = [];
const render = async (element: React.ReactElement) => {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(element);
  });
  mounted.push(renderer);
  return renderer;
};
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  });
};
const shown = (renderer: ReactTestRenderer, text: string) => JSON.stringify(renderer.toJSON()).includes(text);

/** The nearest pressable whose own text is exactly `label`. */
const findPress = (renderer: ReactTestRenderer, label: string) => {
  const target = renderer.root.findAll(
    (node) => typeof node.props.onPress === 'function' && node.findAll((child) => child.props.children === label).length > 0,
  )[0];
  if (!target) throw new Error(`No pressable labelled ${label}`);
  return target;
};

/** Presses the nearest pressable whose own text is exactly `label`. */
const press = async (renderer: ReactTestRenderer, label: string) => {
  const target = findPress(renderer, label);
  await act(async () => {
    target.props.onPress();
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { sessionId: 'cs_sim_abc' };
  openUrl.mockResolvedValue(true);
});

afterEach(() => {
  for (const renderer of mounted.splice(0)) act(() => renderer.unmount());
  jest.useRealTimers();
});

describe('payment helpers', () => {
  it('formats pesos with a thousands comma and the countdown as m:ss', () => {
    expect(pesos(25)).toBe('₱25.00');
    expect(pesos(1000)).toBe('₱1,000.00');
    expect(formatCountdown(29 * 60 + 58)).toBe('29:58');
    expect(formatCountdown(5)).toBe('0:05');
  });

  it('counts whole seconds to the server expiry and never below zero', () => {
    const now = Date.parse('2026-12-17T10:00:00Z');
    expect(secondsLeft('2026-12-17T10:30:00Z', now)).toBe(1800);
    expect(secondsLeft('2026-12-17T09:59:00Z', now)).toBe(0);
    expect(secondsLeft('not a time', now)).toBe(0);
  });
});

describe('Checkout screen', () => {
  it('shows the package, the amount, the test-mode note and the live countdown', async () => {
    getApi.mockResolvedValue(checkout({ credits: 20, amount: 450, balance: 5 }));
    const renderer = await render(<CheckoutScreen />);
    await flush();

    expect(getApi).toHaveBeenCalledWith('cs_sim_abc');
    expect(shown(renderer, '20 credits')).toBe(true);
    expect(shown(renderer, '₱450.00')).toBe(true);
    expect(shown(renderer, 'Test mode: no real money is charged.')).toBe(true);
    expect(shown(renderer, 'Secure · 30:00')).toBe(true);
    expect(shown(renderer, '→')).toBe(true);
    expect(shown(renderer, '25 credits')).toBe(true);
    expect(shown(renderer, 'Pay ₱450.00')).toBe(true);
  });

  it('pays once with the chosen method, then shows the receipt and refreshes the balance', async () => {
    getApi.mockResolvedValue(checkout());
    payApi.mockResolvedValue(checkout({ status: 'paid', method: 'maya', balance: 6 }));
    const renderer = await render(<CheckoutScreen />);
    await flush();

    await press(renderer, 'Maya');
    const pay = findPress(renderer, 'Pay ₱25.00');
    await act(async () => {
      pay.props.onPress();
      pay.props.onPress(); // a second tap before the first request returns
    });
    await flush();

    expect(payApi).toHaveBeenCalledTimes(1);
    expect(payApi).toHaveBeenCalledWith('cs_sim_abc', 'maya');
    expect(announce).toHaveBeenCalledTimes(1);
    expect(mockNavigation.replace).toHaveBeenCalledWith('PaymentSuccess', { sessionId: 'cs_sim_abc' });
  });

  it('shows the server message and the current status when the payment fails', async () => {
    getApi.mockResolvedValueOnce(checkout()).mockResolvedValueOnce(checkout({ status: 'expired' }));
    payApi.mockRejectedValue(new ApiError(409, 'This checkout has expired. Start a new purchase.'));
    const renderer = await render(<CheckoutScreen />);
    await flush();

    await press(renderer, 'Pay ₱25.00');
    await flush();

    expect(shown(renderer, 'This checkout has expired. Start a new purchase.')).toBe(true);
    expect(announce).not.toHaveBeenCalled();
    expect(mockNavigation.replace).toHaveBeenCalledWith('PaymentNotCompleted', { sessionId: 'cs_sim_abc' });
  });

  it('cancels the checkout and shows the not-completed screen', async () => {
    getApi.mockResolvedValue(checkout());
    cancelApi.mockResolvedValue(checkout({ status: 'cancelled' }));
    const renderer = await render(<CheckoutScreen />);
    await flush();

    await press(renderer, 'Cancel');
    await flush();

    expect(cancelApi).toHaveBeenCalledWith('cs_sim_abc');
    expect(payApi).not.toHaveBeenCalled();
    expect(mockNavigation.replace).toHaveBeenCalledWith('PaymentNotCompleted', { sessionId: 'cs_sim_abc' });
  });

  it('goes straight to the result when the checkout is already over', async () => {
    getApi.mockResolvedValue(checkout({ status: 'cancelled' }));
    await render(<CheckoutScreen />);
    await flush();

    expect(mockNavigation.replace).toHaveBeenCalledWith('PaymentNotCompleted', { sessionId: 'cs_sim_abc' });
  });

  it('treats a pending checkout whose time has run out as expired', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(Date.parse('2026-12-17T10:00:00Z'));
    getApi
      .mockResolvedValueOnce(checkout({ expires_at: '2026-12-17T10:00:02Z' }))
      .mockResolvedValueOnce(checkout({ status: 'pending', expires_at: '2026-12-17T10:00:02Z' }));
    await render(<CheckoutScreen />);
    await flush();
    expect(mockNavigation.replace).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    await flush();

    expect(mockNavigation.replace).toHaveBeenCalledWith('PaymentNotCompleted', { sessionId: 'cs_sim_abc' });
  });
});

describe('Payment successful screen', () => {
  it('shows the receipt from the server record, with the checkout id and no invented invoice number', async () => {
    getApi.mockResolvedValue(checkout({ status: 'paid', method: 'gcash', paid_at: '2026-12-17T10:05:00Z', balance: 21, credits: 1 }));
    const renderer = await render(<PaymentSuccessScreen />);
    await flush();

    expect(shown(renderer, 'Payment successful')).toBe(true);
    expect(shown(renderer, 'GCash')).toBe(true);
    expect(shown(renderer, 'cs_sim_abc')).toBe(true);
    expect(shown(renderer, '21 credits')).toBe(true);
    expect(shown(renderer, '₱25.00')).toBe(true);
    expect(shown(renderer, 'INV-')).toBe(false);
  });

  it('sends the buyer to a scan or the dashboard, with the payment screens left behind', async () => {
    getApi.mockResolvedValue(checkout({ status: 'paid', method: 'gcash', balance: 6 }));
    const renderer = await render(<PaymentSuccessScreen />);
    await flush();

    await press(renderer, 'Run a scan');
    expect(mockNavigation.reset).toHaveBeenLastCalledWith({ index: 0, routes: [{ name: 'Main', params: { screen: 'Upload' } }] });

    await press(renderer, 'Dashboard');
    expect(mockNavigation.reset).toHaveBeenLastCalledWith({ index: 0, routes: [{ name: 'Main', params: { screen: 'Home' } }] });
  });

  it('goes back to the report it was bought from, which is still underneath', async () => {
    getApi.mockResolvedValue(checkout({ status: 'paid', method: 'gcash', balance: 6 }));
    Object.assign(mockNavigation, { getState: () => ({ routes: [{ name: 'Main' }, { name: 'Report' }, { name: 'PaymentSuccess' }] }) });
    const renderer = await render(<PaymentSuccessScreen />);
    await flush();

    await press(renderer, 'Back to the result screen');
    expect(mockNavigation.goBack).toHaveBeenCalled();
    expect(shown(renderer, 'Run a scan')).toBe(false);
    delete (mockNavigation as { getState?: unknown }).getState;
  });

  it('returns to the not-completed screen when the checkout is not paid', async () => {
    getApi.mockResolvedValue(checkout({ status: 'cancelled' }));
    await render(<PaymentSuccessScreen />);
    await flush();

    expect(mockNavigation.replace).toHaveBeenCalledWith('PaymentNotCompleted', { sessionId: 'cs_sim_abc' });
  });
});

describe('Payment not completed screen', () => {
  it('says the checkout timed out, that nothing was charged and what the balance is', async () => {
    getApi.mockResolvedValue(checkout({ status: 'expired', balance: 20 }));
    const renderer = await render(<PaymentNotCompletedScreen />);
    await flush();

    expect(shown(renderer, 'Payment didn’t go through')).toBe(true);
    expect(shown(renderer, 'This checkout has expired. Nothing was charged.')).toBe(true);
    expect(shown(renderer, 'You weren’t charged')).toBe(true);
    expect(shown(renderer, '₱0.00 taken · credits still at 20')).toBe(true);
  });

  it('says a cancelled checkout was cancelled', async () => {
    getApi.mockResolvedValue(checkout({ status: 'cancelled' }));
    const renderer = await render(<PaymentNotCompletedScreen />);
    await flush();

    expect(shown(renderer, 'This checkout was cancelled. Nothing was charged.')).toBe(true);
  });

  it('starts a new checkout for the same package on Try again', async () => {
    getApi.mockResolvedValue(checkout({ status: 'expired', credits: 20, method: 'gcash' }));
    createApi.mockResolvedValue({ session_id: 'cs_sim_new', checkout_url: '', status: 'pending', amount: 450, credits: 20, expires_at: inMinutes(30), return_to: 'app' });
    const renderer = await render(<PaymentNotCompletedScreen />);
    await flush();

    await press(renderer, 'Try again');
    await flush();

    expect(createApi).toHaveBeenCalledWith(20, 'app');
    expect(mockNavigation.replace).toHaveBeenCalledWith('Checkout', { sessionId: 'cs_sim_new' });
  });

  it('checks the status on Already paid? and leaves for the receipt once it is paid', async () => {
    getApi
      .mockResolvedValueOnce(checkout({ status: 'expired' }))
      .mockResolvedValueOnce(checkout({ status: 'paid', balance: 6 }));
    const renderer = await render(<PaymentNotCompletedScreen />);
    await flush();

    await press(renderer, 'Already paid?');
    await flush();

    expect(mockNavigation.replace).toHaveBeenCalledWith('PaymentSuccess', { sessionId: 'cs_sim_abc' });
  });

  it('says a still-unpaid checkout is not paid, when asked', async () => {
    getApi
      .mockResolvedValueOnce(checkout({ status: 'expired' }))
      .mockResolvedValueOnce(checkout({ status: 'expired' }));
    const renderer = await render(<PaymentNotCompletedScreen />);
    await flush();

    await press(renderer, 'Already paid?');
    await flush();

    expect(shown(renderer, 'Still not paid. Nothing was charged.')).toBe(true);
    expect(mockNavigation.replace).not.toHaveBeenCalled();
  });

  it('emails the support address from the website on Contact support', async () => {
    getApi.mockResolvedValue(checkout({ status: 'expired' }));
    const renderer = await render(<PaymentNotCompletedScreen />);
    await flush();

    await press(renderer, 'Contact support');
    await flush();

    expect(openUrl).toHaveBeenCalledWith('mailto:resync.uc.edu@gmail.com');
    expect(notify).not.toHaveBeenCalled();
  });

  it('goes back to the dashboard', async () => {
    getApi.mockResolvedValue(checkout({ status: 'expired' }));
    const renderer = await render(<PaymentNotCompletedScreen />);
    await flush();

    await press(renderer, '← Back to dashboard');

    expect(mockNavigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Main', params: { screen: 'Home' } }] });
  });
});
