import React, { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Checkout, CheckoutMethodId, createCheckoutApi, getCheckoutApi } from '../../services/api';
import { CHECKOUT_METHODS, SUPPORT_EMAIL, checkoutMethodLabel } from '../../services/checkout';
import { notify } from '../../services/notify';
import { fonts } from '../../theme/colors';
import { brand, cardStyle } from '../../theme/brand';
import { LineIcon, LineIconName } from '../../components/LineIcon';
import { PressableScale } from '../../components/PressableScale';
import { PaymentFrame } from './PaymentFrame';

type Nav = NativeStackNavigationProp<RootStackParamList, 'PaymentNotCompleted'>;

const errorOr = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

const Option: React.FC<{ icon: LineIconName; title: string; sub: string; onPress: () => void; disabled?: boolean; primary?: boolean }> = ({
  icon, title, sub, onPress, disabled, primary,
}) => (
  <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={[styles.option, primary && styles.optionPrimary]}>
    <View style={[styles.optionIcon, primary && styles.optionIconPrimary]}>
      <LineIcon name={icon} size={18} color={primary ? '#FFFFFF' : brand.primary} />
    </View>
    <View style={styles.flex1}>
      <Text style={styles.optionTitle}>{title}</Text>
      <Text style={styles.optionSub}>{sub}</Text>
    </View>
    <LineIcon name="arrowRight" size={16} color={brand.icon} />
  </Pressable>
);

/** A checkout that was cancelled or ran out of time. Nothing was charged; the buyer chooses what to do next. */
export const PaymentNotCompletedScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { sessionId } = useRoute<RouteProp<RootStackParamList, 'PaymentNotCompleted'>>().params;
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [loadError, setLoadError] = useState('');
  const [lookup, setLookup] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // a second tap before the first request returns does nothing

  useEffect(() => {
    let live = true;
    getCheckoutApi(sessionId)
      .then((next) => {
        if (!live) return;
        if (next.status === 'paid') navigation.replace('PaymentSuccess', { sessionId });
        else setCheckout(next);
      })
      .catch((error) => { if (live) setLoadError(errorOr(error, "This checkout couldn't be loaded. Try again.")); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  const goHome = () => navigation.reset({ index: 0, routes: [{ name: 'Main', params: { screen: 'Home' } }] });

  // A new checkout for the same package, opened with the chosen method.
  async function startAgain(method?: CheckoutMethodId) {
    if (busyRef.current || !checkout) return;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    try {
      const next = await createCheckoutApi(checkout.credits, 'app');
      navigation.replace('Checkout', { sessionId: next.session_id, initialMethod: method });
    } catch (error) {
      setActionError(errorOr(error, "We couldn't start a new payment. Try again."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function checkStatus() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setLookup('');
    try {
      const next = await getCheckoutApi(sessionId);
      if (next.status === 'paid') {
        navigation.replace('PaymentSuccess', { sessionId });
        return;
      }
      setCheckout(next);
      setLookup(next.status === 'pending'
        ? 'Not paid yet. Your credits are added once the payment is paid.'
        : 'Still not paid. Nothing was charged.');
    } catch (error) {
      setLookup(errorOr(error, "Couldn't check the status. Try again in a moment."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const contactSupport = () => {
    Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {
      notify({ kind: 'error', title: "Couldn't open your email app", message: `Write to ${SUPPORT_EMAIL}.` });
    });
  };

  if (loadError) {
    return (
      <PaymentFrame title="Payment">
        <Text style={styles.error} accessibilityRole="alert">{loadError}</Text>
      </PaymentFrame>
    );
  }
  if (!checkout) {
    return (
      <PaymentFrame title="Payment">
        <Text style={styles.muted}>Loading…</Text>
      </PaymentFrame>
    );
  }

  const cancelled = checkout.status === 'cancelled';
  const otherMethod = CHECKOUT_METHODS.find((option) => option.id !== checkout.method)?.id ?? 'maya';
  return (
    <PaymentFrame title="Payment">
      <View style={styles.hero}>
        <View style={styles.heroIcon}>
          <LineIcon name={cancelled ? 'close' : 'clock'} size={26} color="#D97706" strokeWidth={2.2} />
        </View>
        <Text style={styles.heroTitle}>{cancelled ? 'Payment cancelled' : "Payment didn't go through"}</Text>
        <Text style={styles.heroSub}>
          {cancelled ? 'This checkout was cancelled before it was paid.' : 'The checkout timed out before the payment was completed.'}
        </Text>
        <View style={styles.safe}>
          <LineIcon name="shield" size={16} color={brand.success} />
          <Text style={styles.safeText}>
            <Text style={styles.safeBold}>You weren't charged.</Text> {`Credits still at ${checkout.balance}.`}
          </Text>
        </View>
      </View>

      <Text style={styles.kicker}>What would you like to do?</Text>
      <Option icon="reset" title="Try again" sub="Same package, new checkout" onPress={() => void startAgain()} disabled={busy} primary />
      <Option
        icon="linkAlt"
        title="Use another method"
        sub={`Switch to ${checkoutMethodLabel(otherMethod)}`}
        onPress={() => void startAgain(otherMethod)}
        disabled={busy}
      />
      <Option icon="scanCheck" title="Already approved it?" sub="Check the payment status" onPress={() => void checkStatus()} disabled={busy} />
      {!!lookup && <Text style={styles.lookup} accessibilityRole="alert">{lookup}</Text>}
      {!!actionError && <Text style={styles.error} accessibilityRole="alert">{actionError}</Text>}

      <View style={styles.footer}>
        <Pressable onPress={goHome} accessibilityRole="button" hitSlop={8}>
          <Text style={styles.footLink}>← Back to dashboard</Text>
        </Pressable>
        <PressableScale onPress={contactSupport} accessibilityRole="link">
          <Text style={styles.footLinkStrong}>Contact support</Text>
        </PressableScale>
      </View>
    </PaymentFrame>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1, minWidth: 0 },
  muted: { fontFamily: fonts.sans[400], fontSize: 14, color: brand.muted },
  error: { fontFamily: fonts.sans[600], fontSize: 13, lineHeight: 18, color: brand.danger },
  hero: { ...cardStyle, padding: 20, alignItems: 'center', gap: 8, backgroundColor: '#FFF9EF', borderColor: '#F7E8C4' },
  heroIcon: {
    width: 56, height: 56, borderRadius: 28, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', marginBottom: 4,
  },
  heroTitle: { fontFamily: fonts.sans[800], fontSize: 20, color: brand.ink, textAlign: 'center' },
  heroSub: { fontFamily: fonts.sans[400], fontSize: 13, lineHeight: 18, textAlign: 'center', color: brand.sub },
  safe: {
    marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 12,
    borderRadius: 12, backgroundColor: '#FFFFFF',
  },
  safeText: { fontFamily: fonts.sans[400], fontSize: 13, color: brand.sub },
  safeBold: { fontFamily: fonts.sans[800], color: brand.ink },
  kicker: { fontFamily: fonts.sans[800], fontSize: 11, letterSpacing: 0.8, color: brand.hint, marginTop: 4 },
  option: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16,
    borderWidth: 1, borderColor: brand.line, backgroundColor: '#FFFFFF',
  },
  optionPrimary: { borderColor: brand.primary, borderWidth: 1.5, backgroundColor: brand.tint },
  optionIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: brand.tint, alignItems: 'center', justifyContent: 'center' },
  optionIconPrimary: { backgroundColor: brand.primary },
  optionTitle: { fontFamily: fonts.sans[800], fontSize: 14.5, color: brand.ink },
  optionSub: { marginTop: 2, fontFamily: fonts.sans[400], fontSize: 12, color: brand.muted },
  lookup: { fontFamily: fonts.sans[600], fontSize: 13, lineHeight: 18, color: brand.sub },
  footer: { marginTop: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  footLink: { fontFamily: fonts.sans[600], fontSize: 13, color: brand.sub },
  footLinkStrong: { fontFamily: fonts.sans[800], fontSize: 13, color: brand.primary },
});
