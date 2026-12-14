import {describe, expect, it} from '@jest/globals';
import {paymentChanges} from '../src/services/paymentStatus';
import type {CreditPayment} from '../src/services/api';

// Ported from the website's lib/paymentStatus.test.ts: the same decisions, notices and wording.
const request = (id: string, review_state: string, extra: Partial<CreditPayment> = {}) =>
  ({
    pymt_txn_id: id,
    reference: `RS-${id}`,
    reference_number: `GC-${id}`,
    status: 'approved',
    review_state,
    credit_amount: 5,
    credits_taken_back: 0,
    reject_reason: null,
    amount: 250,
    method: 'gcash',
    has_proof: true,
    submitted_at: '2026-12-01T00:00:00Z',
    reviewed_at: null,
    payer_name: null,
    ...extra,
  }) as CreditPayment;

describe('paymentChanges', () => {
  it('never announces simulated checkouts, which have no review', () => {
    const simulated = (id: string, gateway_status: string) => request(id, 'not_required', { provider: 'simulated', gateway_status, status: 'approved' } as never);
    const first = paymentChanges(null, [simulated('S', 'pending')]);
    expect(paymentChanges(first.seen, [simulated('S', 'paid')]).notices).toEqual([]);
  });

  it('announces a purchase an administrator confirms or rejects once, with the typed reference and the reason', () => {
    const first = paymentChanges(null, [request('A', 'unreviewed'), request('B', 'unreviewed')]);
    expect(first.notices).toEqual([]);
    const next = paymentChanges(first.seen, [request('A', 'confirmed'), request('B', 'rejected', {reject_reason: 'Wrong amount', credits_taken_back: 5})]);
    expect(next.notices.map(n => n.title)).toEqual(['Payment confirmed', 'Payment rejected']);
    expect(next.notices[0].message).toBe('GC-A: 5 credits in your balance.');
    expect(next.notices[1].message).toBe('GC-B: Wrong amount. 5 credits taken back.');
    expect(paymentChanges(next.seen, [request('A', 'confirmed'), request('B', 'rejected')]).notices).toEqual([]);
  });

  it('does not announce old decisions on the first look, but does announce one decided before the app saw it unreviewed', () => {
    expect(paymentChanges(null, [request('A', 'confirmed')]).notices).toEqual([]);
    expect(paymentChanges({}, [request('C', 'confirmed')]).notices.map(n => n.title)).toEqual(['Payment confirmed']);
  });

  it('puts a rejection decided in the same check as a confirmation last, so the pop-up shows it', () => {
    const first = paymentChanges(null, [request('R', 'unreviewed'), request('C', 'unreviewed')]);
    const next = paymentChanges(first.seen, [request('R', 'rejected', {reject_reason: 'Blurry'}), request('C', 'confirmed')]);
    expect(next.notices.map(n => n.title)).toEqual(['Payment confirmed', 'Payment rejected']);
    expect(next.notices[1].message).toBe('GC-R: Blurry. No credits were taken back.');
  });

  it('ends a reason with a full stop, and keeps one that already ends a sentence', () => {
    const first = paymentChanges(null, [request('X', 'unreviewed')]);
    const next = paymentChanges(first.seen, [request('X', 'rejected', {reject_reason: 'The amount is wrong!', credits_taken_back: 1})]);
    expect(next.notices[0].message).toBe('GC-X: The amount is wrong! 1 credit taken back.');
  });

  it('says no reason was given when the reject reason is missing', () => {
    const first = paymentChanges(null, [request('Y', 'unreviewed')]);
    const next = paymentChanges(first.seen, [request('Y', 'rejected')]);
    expect(next.notices[0].message).toBe('GC-Y: No reason given. No credits were taken back.');
  });

  it('falls back to a plain name when the purchase has no typed reference', () => {
    const first = paymentChanges(null, [request('Z', 'unreviewed', {reference_number: null})]);
    const next = paymentChanges(first.seen, [request('Z', 'confirmed', {reference_number: null})]);
    expect(next.notices[0].message).toBe('Payment: 5 credits in your balance.');
  });
});
