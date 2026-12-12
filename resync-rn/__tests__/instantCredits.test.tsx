import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { BuyCreditsSheet } from '../src/components/credits/BuyCreditsSheet';
import { PaymentRows } from '../src/components/credits/PaymentRows';
import { UsageScreen } from '../src/screens/UsageScreen';
import { ApiError, CreditPayment, getCreditBalanceApi, getCreditHistoryApi, getCreditPaymentsApi, purchaseCreditsApi } from '../src/services/api';
import { readBase64 } from '../src/services/wordDoc';
import { notify } from '../src/services/notify';

jest.mock('@react-native-documents/picker', () => ({
  types: { images: 'images', pdf: 'pdf' },
  pick: jest.fn(),
}));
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
jest.mock('../src/services/wordDoc', () => ({ readBase64: jest.fn(async () => 'AAAA') }));
jest.mock('../src/services/notify', () => ({ notify: jest.fn() }));
jest.mock('../src/services/notifications', () => ({
  addPaymentNotification: jest.fn(async () => undefined),
  paymentToastNotice: jest.fn(() => null),
}));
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
    getCreditBalanceApi: jest.fn(),
    getCreditHistoryApi: jest.fn(),
    getCreditPaymentsApi: jest.fn(),
    purchaseCreditsApi: jest.fn(),
  };
});

const pick = require('@react-native-documents/picker').pick as jest.Mock<any>;
const purchase = jest.mocked(purchaseCreditsApi);
const readFile = jest.mocked(readBase64);
const balanceApi = jest.mocked(getCreditBalanceApi);
const historyApi = jest.mocked(getCreditHistoryApi);
const paymentsApi = jest.mocked(getCreditPaymentsApi);

const PNG = { uri: 'file://receipt.png', name: 'receipt.png', type: 'image/png', size: 1000 };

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

const typeInto = (renderer: ReactTestRenderer, placeholder: string, value: string) => {
  const input = renderer.root.findAll((node) => node.props.placeholder === placeholder && typeof node.props.onChangeText === 'function')[0];
  act(() => input.props.onChangeText(value));
};

const sheetAtPayment = (onPurchased = jest.fn()) => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<BuyCreditsSheet visible onClose={jest.fn()} onPurchased={onPurchased} />);
    mounted.push(renderer);
  });
  press(renderer, 'Continue to Payment');
  return { renderer, onPurchased };
};

const fillReceipt = (renderer: ReactTestRenderer, reference = '1234 567 890') => {
  typeInto(renderer, 'e.g. 1234 567 890', reference);
  typeInto(renderer, 'Juan Dela Cruz', 'Juan Dela Cruz');
  press(renderer, 'Choose a screenshot or PDF');
};

const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  });
};

const mounted: ReactTestRenderer[] = [];

afterEach(() => {
  for (const renderer of mounted.splice(0)) act(() => renderer.unmount());
});

beforeEach(() => {
  jest.clearAllMocks();
  pick.mockResolvedValue([PNG]);
  readFile.mockResolvedValue('AAAA');
  purchase.mockResolvedValue({
    pymt_txn_id: 'p9', checkout_reference: 'c9', amount: 450, credit_amount: 20, balance: 25,
    method: 'gcash', status: 'approved', review_state: 'unreviewed',
  });
});

describe('buy credits sheet', () => {
  it('offers GCash and bank transfer only, never card', () => {
    const { renderer } = sheetAtPayment();
    expect(shown(renderer, 'GCash')).toBe(true);
    expect(shown(renderer, 'Bank transfer')).toBe(true);
    expect(shown(renderer, 'Card')).toBe(false);
    expect(shown(renderer, '4242')).toBe(false);
  });

  it.each<[string, string]>([
    ['gcash', 'GCash'],
    ['bank_transfer', 'Bank transfer'],
  ])('submits a %s purchase with the reference, receipt and payer name, then reports the server balance', async (method, tab) => {
    const { renderer, onPurchased } = sheetAtPayment();
    if (method === 'bank_transfer') press(renderer, tab);
    fillReceipt(renderer);
    await flush();

    press(renderer, 'Add 20 credits');
    await flush();

    expect(purchase).toHaveBeenCalledWith(20, method, {
      reference_number: '1234 567 890',
      payer_name: 'Juan Dela Cruz',
      file_name: 'receipt.png',
      content_type: 'image/png',
      proof_data: 'AAAA',
    });
    expect(onPurchased).toHaveBeenCalledWith(25, 20, 450);
  });

  it('asks for a reference number and a receipt before sending anything', async () => {
    const { renderer } = sheetAtPayment();
    press(renderer, 'Add 20 credits');
    await flush();
    expect(shown(renderer, 'Enter the reference number: 4 to 40 letters, numbers, spaces or dashes.')).toBe(true);
    expect(purchase).not.toHaveBeenCalled();

    typeInto(renderer, 'e.g. 1234 567 890', 'ABCD-1234');
    press(renderer, 'Add 20 credits');
    await flush();
    expect(shown(renderer, 'Attach a screenshot or PDF of your receipt.')).toBe(true);
    expect(purchase).not.toHaveBeenCalled();
  });

  it('refuses a receipt over 2 MB before sending', async () => {
    pick.mockResolvedValue([{ ...PNG, size: 3 * 1024 * 1024 }]);
    const { renderer } = sheetAtPayment();
    press(renderer, 'Choose a screenshot or PDF');
    await flush();
    expect(shown(renderer, 'That file is larger than 2 MB')).toBe(true);
    expect(purchase).not.toHaveBeenCalled();
  });

  it('refuses a receipt whose encoded data is over 2 MB, even when the picker gave no size', async () => {
    pick.mockResolvedValue([{ ...PNG, size: null }]);
    readFile.mockResolvedValue('A'.repeat(3_000_000));
    const { renderer } = sheetAtPayment();
    fillReceipt(renderer);
    await flush();
    press(renderer, 'Add 20 credits');
    await flush();
    expect(shown(renderer, 'That file is larger than 2 MB')).toBe(true);
    expect(purchase).not.toHaveBeenCalled();
  });

  it('refuses a file that is not PNG, JPEG, WebP or PDF before sending', async () => {
    pick.mockResolvedValue([{ ...PNG, name: 'notes.txt', type: 'text/plain' }]);
    const { renderer } = sheetAtPayment();
    press(renderer, 'Choose a screenshot or PDF');
    await flush();
    expect(shown(renderer, 'Upload a PNG, JPEG, WebP or PDF file.')).toBe(true);
    expect(purchase).not.toHaveBeenCalled();
  });

  it.each([
    [409, 'That reference number has already been used.'],
    [413, 'The proof of payment is larger than 2 MB.'],
    [422, 'Enter a reference number of 4 to 40 letters, numbers, spaces or dashes.'],
    [503, 'Your payment could not be recorded. No credits were added.'],
  ])('shows the server message on %i', async (status, message) => {
    purchase.mockRejectedValue(new ApiError(status, message));
    const { renderer } = sheetAtPayment();
    fillReceipt(renderer);
    await flush();
    press(renderer, 'Add 20 credits');
    await flush();
    expect(shown(renderer, message)).toBe(true);
  });
});

describe('payments list', () => {
  const base: CreditPayment = {
    pymt_txn_id: 'p1', status: 'pending', credit_amount: 5, amount: 125, method: 'gcash',
    reference_number: 'GC 1111 2222', payer_name: null, has_proof: true,
    submitted_at: '2026-12-10T03:00:00Z', reviewed_at: null, reject_reason: null,
    review_state: 'unreviewed', credits_taken_back: 0,
  };

  it('renders a rejected payment with its reason, the credits taken back and the review state', () => {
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

  it('says in plain words what happened to a failed or waiting payment', () => {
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
});

describe('usage screen after a purchase', () => {
  it('shows the server balance at once and lists the new payment', async () => {
    balanceApi.mockResolvedValue(5);
    historyApi.mockResolvedValue([]);
    paymentsApi.mockResolvedValueOnce([]).mockResolvedValue([{
      pymt_txn_id: 'p9', status: 'approved', credit_amount: 20, amount: 450, method: 'gcash',
      reference_number: '1234 567 890', payer_name: null, has_proof: true,
      submitted_at: '2026-12-12T03:00:00Z', reviewed_at: null, reject_reason: null,
      review_state: 'unreviewed', credits_taken_back: 0,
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
    fillReceipt(renderer);
    await flush();
    press(renderer, 'Add 20 credits');
    await flush();

    expect(renderer.root.findAll((node) => node.props.children === 25).length).toBeGreaterThan(0);
    expect(shown(renderer, 'Credits added')).toBe(true);
    expect(shown(renderer, '20 credits · ₱450')).toBe(true);
    expect(notify).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'error' }));
  });
});
