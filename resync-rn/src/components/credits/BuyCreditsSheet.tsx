import React, { useEffect, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import { LineIcon } from '../LineIcon';
import { PressableScale } from '../PressableScale';
import { createCheckoutApi } from '../../services/api';
import { checkoutPageUrl } from '../../services/checkout';
import { NoticeHost } from '../NoticeHost';

const PACKAGES = [
  { name: 'Quick Scan', credits: 1, desc: 'One manuscript, one check', price: '₱25', unit: '₱25.00 / credit' },
  { name: 'Starter', credits: 5, desc: 'Small batch of revisions', price: '₱125', unit: '₱25.00 / credit' },
  { name: 'Standard', credits: 20, desc: 'Full defense preparation', price: '₱450', unit: '₱22.50 / credit', off: '10% OFF' },
  { name: 'Research Team', credits: 50, desc: 'Multi-author or lab use', price: '₱1,000', unit: '₱20.00 / credit', off: '20% OFF' },
];

const creditsWord = (n: number) => `${n} ${n === 1 ? 'Credit' : 'Credits'}`;

interface Props {
  visible: boolean;
  onClose: () => void;
}

/** Buy credits from the Credits mockup: pick a package, then pay on the checkout page, which opens in the browser.
 *  The app learns the result when the buyer comes back through the payment link (see services/checkout.ts). */
export const BuyCreditsSheet: React.FC<Props> = ({ visible, onClose }) => {
  const { width, height } = useWindowDimensions();
  const [selected, setSelected] = useState(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setSelected(2);
    setError(null);
  }, [visible]);

  const pack = PACKAGES[selected];

  const continueToPayment = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const checkout = await createCheckoutApi(pack.credits, 'app');
      try {
        await Linking.openURL(checkoutPageUrl(checkout.session_id));
      } catch {
        setError("Couldn't open the payment page. Check your browser and try again.");
        return;
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || "We couldn't start your payment. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <View style={styles.head}>
      <View style={styles.flex1}>
        <Text style={styles.title}>Buy credits</Text>
        <Text style={styles.sub}>Credits never expire and can unlock a full report.</Text>
      </View>
      <Pressable onPress={onClose} style={styles.close} hitSlop={6} accessibilityLabel="Close">
        <LineIcon name="close" size={18} color="#4A476B" />
      </Pressable>
    </View>
  );

  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { width: width - 20, maxHeight: height * 0.9 }]}>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {header}

            {[0, 2].map((start) => (
              <View key={start} style={styles.packRow}>
                {PACKAGES.slice(start, start + 2).map((p) => {
                  const on = PACKAGES[selected] === p;
                  return (
                    <Pressable key={p.name} onPress={() => setSelected(PACKAGES.indexOf(p))} style={[styles.pack, on && styles.packOn]}>
                      {!!p.off && (
                        <View style={styles.off}>
                          <Text style={styles.offText}>{p.off}</Text>
                        </View>
                      )}
                      <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.radioDot} />}</View>
                      <Text style={styles.packName}>{p.name}</Text>
                      <Text style={styles.packCredits}>
                        <Text style={styles.packCount}>{p.credits}</Text> {p.credits === 1 ? 'Credit' : 'Credits'}
                      </Text>
                      <Text style={styles.packDesc}>{p.desc}</Text>
                      <View style={styles.packFoot}>
                        <Text style={styles.packPrice}>{p.price}</Text>
                        <Text style={styles.packUnit}>{p.unit}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ))}

            <View style={styles.summary}>
              <Text style={styles.summaryText}>
                Selected: <Text style={styles.summaryBold}>{creditsWord(pack.credits)}</Text> for <Text style={styles.summaryBold}>{pack.price}</Text>
              </Text>
              <Text style={styles.summaryNote}>Added once the payment is paid</Text>
              <Text style={styles.summaryNote}>Test mode: no real money is charged.</Text>
            </View>

            {!!error && <Text style={styles.error}>{error}</Text>}

            <View style={styles.actions}>
              <Pressable onPress={onClose} hitSlop={6}>
                <Text style={styles.cancel}>Cancel</Text>
              </Pressable>
              <PressableScale onPress={continueToPayment} style={styles.continue}>
                <Text style={styles.continueText}>{busy ? 'Opening payment…' : 'Continue to Payment'}</Text>
                <LineIcon name="arrowRight" size={16} color="#FFFFFF" />
              </PressableScale>
            </View>
          </ScrollView>
        </View>
      </View>
      <NoticeHost modal />
    </Modal>
  );
};

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
    minWidth: 0,
  },
  root: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 10,
  },
  scrim: {
    backgroundColor: 'rgba(11,10,46,0.5)',
  },
  sheet: {
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  body: {
    padding: 16,
    gap: 14,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  title: {
    fontFamily: fonts.sans[800],
    fontSize: 19,
    color: brand.ink,
  },
  sub: {
    marginTop: 3,
    fontFamily: fonts.sans[400],
    fontSize: 12.5,
    color: '#6B6890',
  },
  close: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  packRow: {
    flexDirection: 'row',
    gap: 10,
  },
  pack: {
    flex: 1,
    minWidth: 0,
    paddingTop: 12,
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E3E2F4',
    backgroundColor: '#FFFFFF',
  },
  packOn: {
    borderWidth: 2,
    borderColor: '#1D5BFF',
    backgroundColor: '#F5F8FF',
    paddingTop: 11,
    paddingHorizontal: 11,
    paddingBottom: 9,
  },
  off: {
    position: 'absolute',
    right: 12,
    top: -8,
    zIndex: 1,
    paddingVertical: 3,
    paddingHorizontal: 6,
    borderRadius: 6,
    backgroundColor: '#1D5BFF',
  },
  offText: {
    fontFamily: fonts.sans[800],
    fontSize: 8.5,
    color: '#FFFFFF',
  },
  radio: {
    position: 'absolute',
    right: 10,
    top: 12,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#CFCDE6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: {
    backgroundColor: '#1D5BFF',
    borderColor: '#1D5BFF',
  },
  radioDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
  },
  packName: {
    fontFamily: fonts.sans[800],
    fontSize: 12,
    color: brand.ink,
  },
  packCredits: {
    marginTop: 6,
    fontFamily: fonts.sans[400],
    fontSize: 12.5,
    color: '#6B6890',
  },
  packCount: {
    fontFamily: fonts.sans[800],
    fontSize: 22,
    color: brand.ink,
  },
  packDesc: {
    marginTop: 2,
    minHeight: 30,
    fontFamily: fonts.sans[400],
    fontSize: 11.5,
    lineHeight: 15,
    color: '#6B6890',
  },
  packFoot: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: 2,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#EEEDF8',
  },
  packPrice: {
    fontFamily: fonts.sans[800],
    fontSize: 17,
    color: brand.ink,
  },
  packUnit: {
    fontFamily: fonts.mono[500],
    fontSize: 9,
    color: '#8B89AD',
  },
  summary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#EEEDFB',
    backgroundColor: '#F7F7FD',
  },
  summaryText: {
    flexShrink: 1,
    fontFamily: fonts.sans[400],
    fontSize: 12,
    color: '#4A476B',
  },
  summaryBold: {
    fontFamily: fonts.sans[800],
    color: brand.ink,
  },
  summaryNote: {
    fontFamily: fonts.sans[400],
    fontSize: 11.5,
    color: '#6B6890',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 18,
  },
  cancel: {
    fontFamily: fonts.sans[700],
    fontSize: 13.5,
    color: '#4A476B',
  },
  continue: {
    height: 46,
    paddingHorizontal: 20,
    borderRadius: 13,
    backgroundColor: '#1D1BD0',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  continueText: {
    fontFamily: fonts.sans[800],
    fontSize: 14.5,
    color: '#FFFFFF',
  },
  error: {
    fontFamily: fonts.sans[600],
    fontSize: 12.5,
    lineHeight: 18,
    color: brand.danger,
  },
});
