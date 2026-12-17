// One card of the "To fix" list (design "5 · Report"): the severity and the points it costs, the heading, one line on why,
// the quoted line, and two buttons: "Show in manuscript" and "How to fix" (opens the full card in a sheet).
import React from 'react';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import type { FixCard as FixCardData, FixItem, FixLevel } from '../../data/report';

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).trimEnd()}…` : text);

/** Same colours as the website's cards: red for Critical, amber for Moderate and Minor, blue for a linking sentence. */
const PILL: Record<FixLevel, { bg: string; ink: string; quote: string; label: string }> = {
  Critical: { bg: '#FFE4EA', ink: '#E11D48', quote: '#FFF1F4', label: '#E11D48' },
  Moderate: { bg: '#FEF3C7', ink: '#B45309', quote: '#FFFBEB', label: '#B45309' },
  Minor: { bg: '#FEF3C7', ink: '#B45309', quote: '#FFFBEB', label: '#B45309' },
  Suggestion: { bg: '#E0F2FE', ink: '#0369A1', quote: '#F0F9FF', label: '#0369A1' },
};

export const FixPreview: React.FC<{
  card: FixCardData;
  onShowWhere: (item: FixItem) => void;
  onShowPlacement: (section: string, placement: 'start' | 'end') => void;
  onHowToFix: () => void;
}> = ({ card, onShowWhere, onShowPlacement, onHowToFix }) => {
  const ink = PILL[card.level];
  const found = card.items.find((item) => item.quote);
  const first = card.items[0];
  const pts = card.points ?? 0;
  const graded = card.level !== 'Suggestion';
  return (
    <View style={styles.card}>
      <View style={styles.pills}>
        <Text style={[styles.pill, { backgroundColor: ink.bg, color: ink.ink }]}>
          {graded ? `${card.level} · ${pts > 0 ? `−${pts} pts` : 'no points'}` : card.tag}
        </Text>
        {pts > 0 ? <Text style={[styles.pill, styles.gain]}>{`+${pts} pts when fixed`}</Text> : null}
      </View>
      <Text style={styles.title}>{card.title}</Text>
      <Text style={styles.why}>{card.why}</Text>
      {found ? (
        <>
          <Text style={[styles.label, { color: ink.label }]}>{`FOUND IN ${found.sectionLabel.toUpperCase()}`}</Text>
          <Text style={[styles.quote, { backgroundColor: ink.quote }]}>{`“${clip(found.quote ?? '', 200)}”`}</Text>
        </>
      ) : null}
      <View style={styles.buttons}>
        <Pressable
          onPress={() => (first ? onShowWhere(first) : card.missingLink && onShowPlacement(card.missingLink.sectionA, 'end'))}
          accessibilityRole="button"
          accessibilityLabel="Show in manuscript"
          style={[styles.button, styles.show]}
        >
          <Text style={styles.showText}>Show in manuscript</Text>
        </Pressable>
        <Pressable onPress={onHowToFix} accessibilityRole="button" accessibilityLabel="How to fix" style={[styles.button, styles.how]}>
          <Text style={styles.howText}>How to fix</Text>
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { gap: 10, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: brand.line, backgroundColor: '#FFFFFF' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  pill: { overflow: 'hidden', borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10, fontFamily: fonts.sans[800], fontSize: 11.5 },
  gain: { backgroundColor: '#DCFCE7', color: '#15803D' },
  title: { fontFamily: fonts.sans[800], fontSize: 17, lineHeight: 23, letterSpacing: -0.2, color: brand.ink },
  why: { fontFamily: fonts.sans[400], fontSize: 13.5, lineHeight: 20, color: '#4B5275' },
  label: { fontFamily: fonts.sans[800], fontSize: 11, letterSpacing: 0.4, marginTop: 2 },
  quote: { paddingVertical: 9, paddingHorizontal: 12, borderRadius: 14, fontFamily: fonts.serif[400], fontSize: 13, lineHeight: 20, color: '#3C3A66' },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 2 },
  button: { flex: 1, minHeight: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  show: { backgroundColor: '#EEEDFF' },
  showText: { fontFamily: fonts.sans[800], fontSize: 12.5, color: brand.primary, textAlign: 'center' },
  how: { backgroundColor: '#FEF6D6' },
  howText: { fontFamily: fonts.sans[800], fontSize: 12.5, color: '#9A4A06' },
});
