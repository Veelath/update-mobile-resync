import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import { CreditPayment } from '../../services/api';

// Plain-language wording, as the website shows it to students.
const STATUS_WORDS: Record<string, string> = {
  pending: 'Pending',
  approved: 'Credits added',
  rejected: 'Rejected',
  failed: 'Not completed',
};

const REVIEW_WORDS: Record<string, string> = {
  unreviewed: 'Waiting for review',
  confirmed: 'Confirmed',
  rejected: 'Rejected by admin',
  not_required: 'No review needed',
};

const METHOD_WORDS: Record<string, string> = {
  gcash: 'GCash',
  bank_transfer: 'Bank transfer',
  maya: 'Maya',
  card: 'Card',
};

// Simulated checkouts, as the website shows them.
const GATEWAY_WORDS: Record<string, string> = {
  pending: 'Pending',
  paid: 'Paid',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

export const statusWord = (status: string) => STATUS_WORDS[status] ?? status;
export const reviewWord = (state: string) => REVIEW_WORDS[state] ?? state;
export const methodWord = (method: string) => METHOD_WORDS[method] ?? method;
export const gatewayWord = (status: string | null | undefined) => (status ? GATEWAY_WORDS[status] ?? status : 'Pending');

const formatWhen = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

const formatAmount = (amount: number) => `₱${amount.toLocaleString('en-PH')}`;

/** The student's own payments, newest first as the server sends them. Null while loading. */
export const PaymentRows: React.FC<{ payments: CreditPayment[] | null }> = ({ payments }) => {
  if (!payments) return <Text style={styles.empty}>Loading your payments…</Text>;
  if (payments.length === 0) return <Text style={styles.empty}>No payments yet. Credits you buy will be listed here.</Text>;
  return (
    <>
      {payments.map((p) => {
        const simulated = p.provider === 'simulated';
        const bad = simulated ? p.gateway_status === 'cancelled' || p.gateway_status === 'expired' : p.status === 'rejected';
        return (
        <View key={p.pymt_txn_id} style={styles.row}>
          <View style={styles.left}>
            <Text style={styles.name}>{`${p.credit_amount} ${p.credit_amount === 1 ? 'credit' : 'credits'} · ${formatAmount(p.amount)}`}</Text>
            <Text style={styles.when}>
              {simulated
                ? `${formatWhen(p.submitted_at)}${p.method ? ` · ${methodWord(p.method)}` : ''}`
                : `${formatWhen(p.submitted_at)} · ${methodWord(p.method ?? '')}${p.reference_number ? ` · Ref ${p.reference_number}` : ''}`}
            </Text>
            {!simulated && p.status === 'rejected' && (
              <Text style={styles.reason}>
                {`Reason: ${p.reject_reason || 'No reason given'}`}
                {p.credits_taken_back > 0 ? `\n${p.credits_taken_back} ${p.credits_taken_back === 1 ? 'credit' : 'credits'} taken back` : ''}
              </Text>
            )}
            {!simulated && p.status === 'failed' && <Text style={styles.reason}>No credits were added.</Text>}
          </View>
          <View style={styles.right}>
            <Text style={[styles.status, bad && styles.statusBad]}>{simulated ? gatewayWord(p.gateway_status) : statusWord(p.status)}</Text>
            {!simulated && <Text style={styles.review}>{reviewWord(p.review_state)}</Text>}
          </View>
        </View>
        );
      })}
    </>
  );
};

const styles = StyleSheet.create({
  empty: {
    paddingTop: 2,
    paddingBottom: 12,
    fontFamily: fonts.sans[400],
    fontSize: 13,
    color: brand.hint,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 13,
    borderTopWidth: 1,
    borderTopColor: '#EEEDF8',
  },
  left: {
    flexShrink: 1,
  },
  right: {
    alignItems: 'flex-end',
    maxWidth: '45%',
  },
  name: {
    fontFamily: fonts.sans[600],
    fontSize: 14,
    color: brand.ink,
  },
  when: {
    marginTop: 2,
    fontFamily: fonts.sans[400],
    fontSize: 11.5,
    color: '#7D7B9E',
  },
  reason: {
    marginTop: 4,
    fontFamily: fonts.sans[400],
    fontSize: 12,
    lineHeight: 17,
    color: '#7D7B9E',
  },
  status: {
    fontFamily: fonts.sans[700],
    fontSize: 12.5,
    color: '#0B9F6E',
    textAlign: 'right',
  },
  statusBad: {
    color: brand.danger,
  },
  review: {
    marginTop: 2,
    fontFamily: fonts.sans[400],
    fontSize: 11.5,
    color: '#6B6890',
    textAlign: 'right',
  },
});
