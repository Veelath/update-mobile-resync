import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { cancelCheckoutApi, Checkout, CheckoutMethodId, getCheckoutApi, payCheckoutApi } from '../../services/api';
import { announceCreditsChanged } from '../../services/credits';
import { CHECKOUT_METHODS, checkoutMethodLabel, formatCountdown, pesos, secondsLeft } from '../../services/checkout';
import { fonts } from '../../theme/colors';
import { brand, cardStyle } from '../../theme/brand';
import { LineIcon } from '../../components/LineIcon';
import { PressableScale } from '../../components/PressableScale';
import { PaymentFrame, TEST_MODE_NOTE } from './PaymentFrame';

type Nav = NativeStackNavigationProp<RootStackParamList, 'Checkout'>;

const errorOr = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);
const credits = (n: number) => `${n} ${n === 1 ? 'credit' : 'credits'}`;

/** The in-app checkout for a session: pick how to pay, pay once, or cancel. Leaves for the result the server records. */
export const CheckoutScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { sessionId, initialMethod } = useRoute<RouteProp<RootStackParamList, 'Checkout'>>().params;
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [loadError, setLoadError] = useState('');
  const [method, setMethod] = useState<CheckoutMethodId>(initialMethod ?? 'gcash');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // a second tap before the first request returns does nothing
  const [now, setNow] = useState(() => Date.now());

  // Shows the result once the server has one. A checkout still pending when its time runs out counts as expired.
  const leave = (next: Checkout, clockEnded: boolean) => {
    if (next.status === 'paid') navigation.replace('PaymentSuccess', { sessionId });
    else if (next.status !== 'pending' || clockEnded) navigation.replace('PaymentNotCompleted', { sessionId });
  };

  useEffect(() => {
    let live = true;
    getCheckoutApi(sessionId)
      .then((data) => {
        if (!live) return;
        setCheckout(data);
        leave(data, false);
      })
      .catch((error) => {
        if (live) setLoadError(errorOr(error, "This checkout couldn't be loaded. Try again."));
      });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const left = checkout ? secondsLeft(checkout.expires_at, now) : null;

  // The countdown reached zero: ask the server once what it recorded, then show the result.
  useEffect(() => {
    if (!checkout || checkout.status !== 'pending' || left !== 0) return;
    let live = true;
    getCheckoutApi(sessionId)
      .then((next) => { if (live) leave(next, true); })
      .catch(() => { if (live) navigation.replace('PaymentNotCompleted', { sessionId }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, checkout?.status, sessionId]);

  const refreshAfterFailure = () => {
    getCheckoutApi(sessionId)
      .then((next) => { setCheckout(next); leave(next, false); })
      .catch(() => { /* the message shown is enough */ });
  };

  async function pay() {
    if (busyRef.current || !checkout) return;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    try {
      const next = await payCheckoutApi(sessionId, method);
      setCheckout(next);
      if (next.status === 'paid') announceCreditsChanged();
      leave(next, false);
    } catch (error) {
      setActionError(errorOr(error, 'The payment did not go through. Nothing was charged. Try again.'));
      refreshAfterFailure();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function cancel() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    try {
      await cancelCheckoutApi(sessionId);
      navigation.replace('PaymentNotCompleted', { sessionId });
    } catch (error) {
      setActionError(errorOr(error, 'The checkout could not be cancelled. Try again.'));
      refreshAfterFailure();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const back = () => navigation.goBack();

  if (loadError) {
    return (
      <PaymentFrame title="Checkout" onBack={back}>
        <Text style={styles.error} accessibilityRole="alert">{loadError}</Text>
      </PaymentFrame>
    );
  }
  if (!checkout) {
    return (
      <PaymentFrame title="Checkout" onBack={back}>
        <Text style={styles.muted}>Loading checkout…</Text>
      </PaymentFrame>
    );
  }

  const label = checkoutMethodLabel(method);
  return (
    <PaymentFrame
      title="Checkout"
      subtitle={`Secure · ${formatCountdown(left ?? 0)}`}
      onBack={back}
      trailing={<View style={styles.testBadge}><Text style={styles.testBadgeText}>Test</Text></View>}
    >
      <View style={[styles.card, styles.bill]}>
        <View style={styles.flex1}>
          <Text style={styles.kicker}>Your bill</Text>
          <Text style={styles.billCredits}>{credits(checkout.credits)}</Text>
          <Pressable onPress={back} hitSlop={6} accessibilityRole="button">
            <Text style={styles.link}>Change package</Text>
          </Pressable>
        </View>
        <Text style={styles.billAmount}>{pesos(checkout.amount)}</Text>
      </View>

      <Text style={styles.heading}>Select a payment method</Text>
      <View style={styles.methods} accessibilityRole="radiogroup">
        {CHECKOUT_METHODS.map((option) => {
          const on = method === option.id;
          return (
            <Pressable
              key={option.id}
              onPress={() => setMethod(option.id)}
              disabled={busy}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: busy }}
              style={[styles.method, on && styles.methodOn]}
            >
              <Text style={styles.methodName}>{option.label}</Text>
              <LineIcon name="chevronRight" size={16} color={on ? brand.primary : brand.icon} />
            </Pressable>
          );
        })}
      </View>

      <LinearGradient colors={['#2563EB', '#1E3A8A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.howTo}>
        <View style={styles.howToTop}>
          <View style={styles.methodChip}><Text style={styles.methodChipText}>{label}</Text></View>
        </View>
        <Text style={styles.howToAmount}>{pesos(checkout.amount)}</Text>
        {[
          `Tap Pay to pay ${pesos(checkout.amount)} with ${label}`,
          'This is a test payment: nothing is charged',
          'Come back and your credits are added',
        ].map((step, index) => (
          <View key={step} style={styles.step}>
            <View style={styles.stepNum}><Text style={styles.stepNumText}>{index + 1}</Text></View>
            <Text style={styles.stepText}>{step}</Text>
          </View>
        ))}
      </LinearGradient>
      <Text style={styles.note}>Simulated payment in test mode. No card or wallet details are needed.</Text>

      <View style={[styles.card, styles.totals]}>
        <Text style={styles.totalLine}>
          {`Balance ${checkout.balance} → `}
          <Text style={styles.totalBold}>{credits(checkout.balance + checkout.credits)}</Text>
        </Text>
        <Text style={styles.note}>{TEST_MODE_NOTE}</Text>
      </View>

      {!!actionError && <Text style={styles.error} accessibilityRole="alert">{actionError}</Text>}

      <PressableScale onPress={pay} disabled={busy} style={[styles.pay, busy && styles.payBusy]} accessibilityRole="button">
        <LineIcon name="lock" size={15} color="#FFFFFF" />
        <Text style={styles.payText}>{busy ? 'Paying…' : `Pay ${pesos(checkout.amount)}`}</Text>
      </PressableScale>
      <Pressable onPress={cancel} disabled={busy} hitSlop={8} style={styles.cancelBtn} accessibilityRole="button">
        <Text style={styles.cancelText}>Cancel</Text>
      </Pressable>
    </PaymentFrame>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1, minWidth: 0 },
  muted: { fontFamily: fonts.sans[400], fontSize: 14, color: brand.muted },
  error: { fontFamily: fonts.sans[600], fontSize: 13, lineHeight: 18, color: brand.danger },
  testBadge: { paddingVertical: 3, paddingHorizontal: 8, borderRadius: 999, backgroundColor: '#FFF3D6' },
  testBadgeText: { fontFamily: fonts.sans[800], fontSize: 11, color: '#8A5A00' },
  card: { ...cardStyle, padding: 16 },
  bill: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  kicker: { fontFamily: fonts.sans[600], fontSize: 12, color: brand.hint },
  billCredits: { marginTop: 2, fontFamily: fonts.sans[800], fontSize: 18, color: brand.ink },
  link: { marginTop: 4, fontFamily: fonts.sans[700], fontSize: 12.5, color: brand.primary },
  billAmount: { fontFamily: fonts.mono[500], fontSize: 16, color: brand.ink },
  heading: { fontFamily: fonts.sans[800], fontSize: 16, color: brand.primary },
  methods: { gap: 10 },
  method: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, paddingHorizontal: 16,
    borderRadius: 14, borderWidth: 1, borderColor: brand.border, backgroundColor: '#FFFFFF',
  },
  methodOn: { borderWidth: 1.5, borderColor: brand.primary, backgroundColor: brand.tint },
  methodName: { fontFamily: fonts.sans[800], fontSize: 15, color: brand.ink },
  howTo: { borderRadius: 18, padding: 18, gap: 10 },
  howToTop: { flexDirection: 'row' },
  methodChip: { paddingVertical: 4, paddingHorizontal: 10, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.18)' },
  methodChipText: { fontFamily: fonts.sans[800], fontSize: 12, color: '#FFFFFF' },
  howToAmount: { fontFamily: fonts.sans[800], fontSize: 28, color: '#FFFFFF' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepNum: { width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' },
  stepNumText: { fontFamily: fonts.sans[800], fontSize: 11, color: '#FFFFFF' },
  stepText: { flexShrink: 1, fontFamily: fonts.sans[600], fontSize: 13, color: '#FFFFFF' },
  note: { fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 17, textAlign: 'center', color: brand.hint },
  totals: { gap: 6 },
  totalLine: { fontFamily: fonts.sans[600], fontSize: 13, color: brand.sub },
  totalBold: { fontFamily: fonts.sans[800], color: brand.ink },
  pay: {
    height: 52, borderRadius: 16, backgroundColor: brand.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  payBusy: { opacity: 0.6 },
  payText: { fontFamily: fonts.sans[800], fontSize: 15, color: '#FFFFFF' },
  cancelBtn: { alignSelf: 'center', paddingVertical: 6 },
  cancelText: { fontFamily: fonts.sans[700], fontSize: 14, color: brand.sub },
});
