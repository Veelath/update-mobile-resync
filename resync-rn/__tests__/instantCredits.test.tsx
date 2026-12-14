import React from 'react';
import { Linking } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { BuyCreditsSheet } from '../src/components/credits/BuyCreditsSheet';
import { PaymentRows } from '../src/components/credits/PaymentRows';
import { UsageScreen } from '../src/screens/UsageScreen';
import { announceCreditsChanged } from '../src/services/credits';
import { ApiError, createCheckoutApi, CreditPayment, getCreditBalanceApi, getCreditHistoryApi, getCreditPaymentsApi } from '../src/services/api';
import { notify } from '../src/services/notify';

jest.mock('react-native-linear-gradient', () => 'Gradient');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), push: jest.fn() }),
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('../src/components/LineIcon', () => ({ LineIcon: () => null }));
jest.mock('../src/components/NoticeHost', () => ({ NoticeHost: () => null }));
jest.mock('../src/components/AppHeader', () => ({ AppHeader: () => null, initialsOf: () => '' }));
jest.mock('../src/components/scan/BackgroundScanProgress', () => ({ BackgroundScanProgress: () => null }));
jest.mock('../src/services/notify', () => ({ notify: jest.fn() }));
jest.mock('../src/services/session', () => ({ getSession: jest.fn(async () => ({ userName: 'Test Reader', emailAlerts: false })) }));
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
    WEB_BASE_URL: 'https://resync-web-m.onrender.com',
    getCreditBalanceApi: jest.fn(),
    getCreditHistoryApi: jest.fn(),
    getCreditPaymentsApi: jest.fn(),
    createCheckoutApi: jest.fn(),
    getCheckoutApi: jest.fn(),
  };
});

const checkoutApi = jest.mocked(createCheckoutApi);
const balanceApi = jest.mocked(getCreditBalanceApi);
const historyApi = jest.mocked(getCreditHistoryApi);
const paymentsApi = jest.mocked(getCreditPaymentsApi);
const openUrl = jest.spyOn(Linking, 'openURL');

const shown = (renderer: ReactTestRenderer, text: string) => JSON.stringify(renderer.toJSON()).includes(text);

/** Presses the nearest pressable whose own text is exactly `label`. */
const press = (renderer: ReactTestRenderer, label: string) => {
  const target = renderer.root.findAll(
    (node) => typeof node.props.onPress === 'function' && node.findAll((child) => child.props.children === label).length > 0,
  )[0];
  if (!target) throw new Error(`No pressable labelled ${label}`);
  act(() => {
    target.props.onPress();
  });
};

const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  });
};

const mounted: ReactTestRenderer[] = [];

const sheet = (onClose = jest.fn()) => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<BuyCreditsSheet visible onClose={onClose} />);
    mounted.push(renderer);
  });
  return { renderer, onClose };
};

afterEach(() => {
  for (const renderer of mounted.splice(0)) act(() => renderer.unmount());
});

beforeEach(() => {
  jest.clearAllMocks();
  openUrl.mockResolvedValue(true);
  checkoutApi.mockResolvedValue({
    session_id: 'cs_sim_abc', checkout_url: '/pay/cs_sim_abc', status: 'pending', amount: 450, credits: 20,
    expires_at: '2026-12-14T10:00:00Z', return_to: 'app',
  });
});

describe('buy credits sheet', () => {
  it('shows the packages and the test-mode note, with no receipt fields', () => {
    const { renderer } = sheet();
    expect(shown(renderer, 'Research Team')).toBe(true);
    expect(shown(renderer, 'Test mode: no real money is charged.')).toBe(true);
    expect(shown(renderer, 'Reference number')).toBe(false);
    expect(shown(renderer, 'Choose a screenshot or PDF')).toBe(false);
  });

  it('creates a checkout for the selected package and opens its page in the browser with return_to=app', async () => {
    const { renderer, onClose } = sheet();
    press(renderer, 'Research Team');
    press(renderer, 'Continue to Payment');
    await flush();

    expect(checkoutApi).toHaveBeenCalledWith(50, 'app');
    expect(openUrl).toHaveBeenCalledWith('https://resync-web-m.onrender.com/pay/cs_sim_abc?return_to=app');
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the server message and stays open when no checkout can be made', async () => {
    checkoutApi.mockRejectedValue(new ApiError(503, 'The payment gateway is not configured.'));
    const { renderer, onClose } = sheet();
    press(renderer, 'Continue to Payment');
    await flush();

    expect(shown(renderer, 'The payment gateway is not configured.')).toBe(true);
    expect(openUrl).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says so when the browser cannot open the checkout page', async () => {
    openUrl.mockRejectedValue(new Error('no browser'));
    const { renderer, onClose } = sheet();
    press(renderer, 'Continue to Payment');
    await flush();

    expect(shown(renderer, "Couldn't open the payment page. Check your browser and try again.")).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('payments list', () => {
  const base: CreditPayment = {
    pymt_txn_id: 'p1', status: 'pending', credit_amount: 5, amount: 125, method: 'gcash',
    reference_number: 'GC 1111 2222', payer_name: null, has_proof: true,
    submitted_at: '2026-12-10T03:00:00Z', reviewed_at: null, reject_reason: null,
    review_state: 'unreviewed', credits_taken_back: 0,
  };

  it('renders a rejected receipt with its reason, the credits taken back and the review state', () => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <PaymentRows payments={[{ ...base, pymt_txn_id: 'p2', status: 'rejected', review_state: 'rejected', method: 'bank_transfer', reject_reason: 'The amount on the receipt is different.', credits_taken_back: 3 }]} />,
      );
    });
    mounted.push(renderer);
    expect(shown(renderer, 'Rejected')).toBe(true);
    expect(shown(renderer, 'Reason: The amount on the receipt is different.')).toBe(true);
    expect(shown(renderer, '3 credits taken back')).toBe(true);
    expect(shown(renderer, 'Rejected by admin')).toBe(true);
    expect(shown(renderer, 'Bank transfer')).toBe(true);
  });

  it('says in plain words what happened to a failed or waiting receipt', () => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<PaymentRows payments={[{ ...base, status: 'failed', review_state: 'not_required' }, { ...base, pymt_txn_id: 'p3' }]} />);
    });
    mounted.push(renderer);
    expect(shown(renderer, 'No credits were added.')).toBe(true);
    expect(shown(renderer, 'Not completed')).toBe(true);
    expect(shown(renderer, 'Waiting for review')).toBe(true);
    expect(shown(renderer, 'No review needed')).toBe(true);
  });

  it('lists simulated checkouts by their gateway status, with no review or receipt wording', () => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <PaymentRows
          payments={[
            { ...base, pymt_txn_id: 's1', provider: 'simulated', session_id: 'cs_sim_a', gateway_status: 'paid', status: 'approved', method: 'gcash', review_state: 'not_required' },
            { ...base, pymt_txn_id: 's2', provider: 'simulated', session_id: 'cs_sim_b', gateway_status: 'expired', status: 'failed', method: null, reference_number: null, review_state: 'not_required' },
            { ...base, pymt_txn_id: 's3', provider: 'simulated', session_id: 'cs_sim_c', gateway_status: 'cancelled', status: 'failed', method: 'maya', review_state: 'not_required' },
          ]}
        />,
      );
    });
    mounted.push(renderer);
    expect(shown(renderer, '5 credits · ₱125')).toBe(true);
    expect(shown(renderer, 'Paid')).toBe(true);
    expect(shown(renderer, 'Expired')).toBe(true);
    expect(shown(renderer, 'Cancelled')).toBe(true);
    expect(shown(renderer, 'Maya')).toBe(true);
    expect(shown(renderer, 'No review needed')).toBe(false);
    expect(shown(renderer, 'No credits were added.')).toBe(false);
    expect(shown(renderer, 'Ref ')).toBe(false);
  });
});

describe('usage screen after a checkout', () => {
  it('lists the simulated purchase once the payment comes back as paid', async () => {
    balanceApi.mockResolvedValue(5);
    historyApi.mockResolvedValue([]);
    paymentsApi.mockResolvedValueOnce([]).mockResolvedValue([{
      pymt_txn_id: 's9', provider: 'simulated', session_id: 'cs_sim_abc', gateway_status: 'paid', status: 'approved', credit_amount: 20, amount: 450,
      method: 'gcash', reference_number: null, payer_name: null, has_proof: false, submitted_at: '2026-12-12T03:00:00Z', reviewed_at: null,
      reject_reason: null, review_state: 'not_required', credits_taken_back: 0,
    }]);

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<UsageScreen />);
    });
    mounted.push(renderer);
    await flush();
    expect(shown(renderer, 'No payments yet.')).toBe(true);

    press(renderer, 'Buy credits');
    press(renderer, 'Continue to Payment');
    await flush();
    expect(openUrl).toHaveBeenCalledWith('https://resync-web-m.onrender.com/pay/cs_sim_abc?return_to=app');

    act(() => announceCreditsChanged());
    await flush();
    expect(shown(renderer, '20 credits · ₱450')).toBe(true);
    expect(shown(renderer, 'Paid')).toBe(true);
    expect(notify).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'error' }));
  });
});
