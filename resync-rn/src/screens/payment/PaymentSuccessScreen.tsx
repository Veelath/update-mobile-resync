import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Checkout, getCheckoutApi } from '../../services/api';
import { checkoutMethodLabel, pesos } from '../../services/checkout';
import { fonts } from '../../theme/colors';
import { brand, cardStyle } from '../../theme/brand';
import { LineIcon } from '../../components/LineIcon';
import { PressableScale } from '../../components/PressableScale';
import { PaymentFrame } from './PaymentFrame';

type Nav = NativeStackNavigationProp<RootStackParamList, 'PaymentSuccess'>;

const credits = (n: number) => `${n} ${n === 1 ? 'credit' : 'credits'}`;
const whenText = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

const Line: React.FC<{ label: string; value: string; strong?: boolean }> = ({ label, value, strong }) => (
  <View style={styles.line}>
    <Text style={[styles.lineLabel, strong && styles.strong]}>{label}</Text>
    <Text style={[styles.lineValue, strong && styles.strong]} numberOfLines={1}>{value}</Text>
  </View>
);

/** The paid checkout as a receipt. Every figure comes from the server's checkout record. */
export const PaymentSuccessScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { sessionId } = useRoute<RouteProp<RootStackParamList, 'PaymentSuccess'>>().params;
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let live = true;
    getCheckoutApi(sessionId)
      .then((next) => {
        if (!live) return;
        if (next.status === 'paid') setCheckout(next);
        else navigation.replace('PaymentNotCompleted', { sessionId });
      })
      .catch(() => { if (live) setLoadError("We couldn't load your receipt. Your balance is on your dashboard."); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  const goTo = (screen: 'Upload' | 'Home') => navigation.reset({ index: 0, routes: [{ name: 'Main', params: { screen } }] });
  // Bought from a report: that report is still underneath, and going back to it unlocks it with the new credits
  const routes = navigation.getState?.()?.routes ?? [];
  const fromReport = routes[routes.length - 2]?.name === 'Report';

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
        <Text style={styles.muted}>Loading your receipt…</Text>
      </PaymentFrame>
    );
  }

  return (
    <PaymentFrame title="Payment">
      <View style={styles.receipt}>
        <Text style={styles.brand}>RESYNC</Text>
        <Text style={styles.receiptKicker}>PAYMENT RECEIPT</Text>
        <View style={styles.dashed} />
        <Line label="Date" value={whenText(checkout.paid_at ?? checkout.created_at)} />
        <Line label="Method" value={checkoutMethodLabel(checkout.method) || '—'} />
        <View style={styles.dashed} />
        <Line label="Credits added" value={`+${checkout.credits}`} />
        <View style={styles.dashed} />
        <Line label="Total" value={pesos(checkout.amount)} strong />
        <Line label="New balance" value={credits(checkout.balance)} />
        <View style={styles.dashed} />
        <Text style={styles.sessionLabel}>Checkout ID</Text>
        <Text style={styles.sessionId} numberOfLines={1} ellipsizeMode="middle" selectable>{checkout.session_id}</Text>
      </View>

      <View style={styles.result}>
        <View style={styles.tick}>
          <LineIcon name="check" size={20} color="#FFFFFF" strokeWidth={2.6} />
        </View>
        <Text style={styles.resultTitle}>Payment successful</Text>
        <Text style={styles.resultSub}>
          {`${credits(checkout.credits)} added. Your balance is now ${checkout.balance}.`}
        </Text>
      </View>

      {fromReport ? (
        <PressableScale onPress={() => navigation.goBack()} style={styles.primary} accessibilityRole="button">
          <Text style={styles.primaryText}>Back to the result screen</Text>
          <LineIcon name="arrowRight" size={16} color="#FFFFFF" />
        </PressableScale>
      ) : (
        <PressableScale onPress={() => goTo('Upload')} style={styles.primary} accessibilityRole="button">
          <Text style={styles.primaryText}>Run a scan</Text>
          <LineIcon name="arrowRight" size={16} color="#FFFFFF" />
        </PressableScale>
      )}
      <PressableScale onPress={() => goTo('Home')} style={styles.secondary} accessibilityRole="button">
        <Text style={styles.secondaryText}>Dashboard</Text>
      </PressableScale>
    </PaymentFrame>
  );
};

const styles = StyleSheet.create({
  muted: { fontFamily: fonts.sans[400], fontSize: 14, color: brand.muted },
  error: { fontFamily: fonts.sans[600], fontSize: 13, lineHeight: 18, color: brand.danger },
  receipt: { ...cardStyle, padding: 18, backgroundColor: '#FFFDF7', borderColor: '#EFEADB', gap: 8 },
  brand: { alignSelf: 'center', fontFamily: fonts.mono[500], fontSize: 16, letterSpacing: 3, color: brand.primary },
  receiptKicker: { alignSelf: 'center', fontFamily: fonts.mono[500], fontSize: 10, letterSpacing: 1.5, color: brand.hint },
  dashed: { height: 1, marginVertical: 4, borderStyle: 'dashed', borderWidth: 0.5, borderColor: brand.dashed },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  lineLabel: { fontFamily: fonts.mono[500], fontSize: 12, color: brand.sub },
  lineValue: { flexShrink: 1, fontFamily: fonts.mono[500], fontSize: 12, color: brand.ink },
  strong: { fontFamily: fonts.mono[500], fontSize: 14, color: brand.ink },
  sessionLabel: { fontFamily: fonts.mono[500], fontSize: 10, color: brand.hint },
  sessionId: { fontFamily: fonts.mono[500], fontSize: 11, color: brand.sub },
  result: { alignItems: 'center', gap: 6, paddingVertical: 6 },
  tick: { width: 44, height: 44, borderRadius: 22, backgroundColor: brand.success, alignItems: 'center', justifyContent: 'center' },
  resultTitle: { marginTop: 4, fontFamily: fonts.sans[800], fontSize: 20, color: brand.ink },
  resultSub: { fontFamily: fonts.sans[400], fontSize: 13, textAlign: 'center', color: brand.sub },
  primary: {
    height: 52, borderRadius: 16, backgroundColor: brand.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  primaryText: { fontFamily: fonts.sans[800], fontSize: 15, color: '#FFFFFF' },
  secondary: {
    height: 48, borderRadius: 14, borderWidth: 1, borderColor: brand.border, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
  },
  secondaryText: { fontFamily: fonts.sans[700], fontSize: 14.5, color: brand.ink },
});
