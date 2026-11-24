import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { brand } from '../theme/brand';
import { dismissNotice, Notice, subscribeNotice } from '../services/notify';

export const NoticeHost: React.FC<{ modal?: boolean }> = ({ modal = false }) => {
  const insets = useSafeAreaInsets();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [shown, setShown] = useState<Notice | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(-12)).current;

  useEffect(() => subscribeNotice((next) => {
    setNotice(next);
    if (next) { setShown(next); }
  }), []);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, { toValue: notice ? 1 : 0, duration: 180, useNativeDriver: true }),
      Animated.timing(slide, { toValue: notice ? 0 : -12, duration: 180, useNativeDriver: true }),
    ]).start(() => {
      if (!notice) { setShown(null); }
    });
  }, [notice, opacity, slide]);

  if (!shown) { return null; }

  const color = shown.kind === 'error' ? brand.danger : shown.kind === 'info' ? '#3B82F6' : '#22C55E';
  const symbol = shown.kind === 'error' ? '×' : shown.kind === 'info' ? 'i' : '✓';

  return (
    <View pointerEvents="box-none" style={[styles.layer, modal && styles.modalLayer]}>
      <Animated.View
        accessibilityRole={shown.kind === 'error' ? 'alert' : 'text'}
        accessibilityLiveRegion={shown.kind === 'error' ? 'assertive' : 'polite'}
        style={[styles.toast, { marginTop: insets.top + 8, opacity, transform: [{ translateY: slide }] }]}
      >
        <View style={[styles.icon, { backgroundColor: color }]}><Text style={styles.iconText}>{symbol}</Text></View>
        <View style={styles.body}>
          <Text style={styles.title}>{shown.title}</Text>
          {!!shown.message && <Text style={styles.message}>{shown.message}</Text>}
        </View>
        <Pressable onPress={dismissNotice} accessibilityLabel="Dismiss notification" hitSlop={8} style={styles.close}>
          <Text style={styles.closeText}>×</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFillObject, zIndex: 1000, alignItems: 'center' },
  modalLayer: { position: 'absolute' },
  toast: {
    alignSelf: 'stretch',
    marginHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 14,
    borderWidth: 1,
    borderColor: '#E6E5F7',
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    shadowColor: brand.ink,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 8,
  },
  icon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  iconText: { color: '#FFFFFF', fontSize: 21, lineHeight: 24, fontWeight: '700' },
  body: { flex: 1, minWidth: 0 },
  title: { fontFamily: 'System', fontSize: 14, fontWeight: '700', color: brand.ink },
  message: { marginTop: 2, fontFamily: 'System', fontSize: 12, lineHeight: 18, color: brand.sub },
  close: { marginLeft: 8, padding: 2 },
  closeText: { color: brand.hint, fontSize: 22, lineHeight: 20 },
});
