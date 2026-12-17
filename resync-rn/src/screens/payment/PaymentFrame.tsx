import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import { LineIcon } from '../../components/LineIcon';

export const TEST_MODE_NOTE = 'Test mode: no real money is charged.';

/** The top bar and page body shared by the three payment screens. */
export const PaymentFrame: React.FC<{
  title: string;
  subtitle?: React.ReactNode;
  onBack?: () => void;
  trailing?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, subtitle, onBack, trailing, children }) => {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        {onBack ? (
          <Pressable onPress={onBack} style={styles.back} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back">
            <LineIcon name="back" size={18} color={brand.ink} />
          </Pressable>
        ) : (
          <View style={styles.back} />
        )}
        <View style={styles.titleBox}>
          <Text style={styles.title}>{title}</Text>
          {subtitle ? <View style={styles.subtitle}>{typeof subtitle === 'string' ? <Text style={styles.subtitleText}>{subtitle}</Text> : subtitle}</View> : null}
        </View>
        <View style={styles.trailing}>{trailing}</View>
      </View>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]} showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: brand.page },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: brand.line },
  back: { width: 36, height: 36, borderRadius: 12, borderWidth: 1, borderColor: brand.line, alignItems: 'center', justifyContent: 'center' },
  titleBox: { flex: 1, alignItems: 'center' },
  title: { fontFamily: fonts.sans[800], fontSize: 16, color: brand.ink },
  subtitle: { marginTop: 2, flexDirection: 'row', alignItems: 'center' },
  subtitleText: { fontFamily: fonts.sans[600], fontSize: 11.5, color: brand.hint },
  trailing: { minWidth: 36, alignItems: 'flex-end' },
  body: { padding: 16, gap: 14 },
});
