// The "Citations" tab (design "5 · Report", the website's CitationsTab): how many sources are public and private, filter chips,
// one row per source with its open link or the reason it is private, and "Show all N sources" after the first five.
import React, { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import type { Citation } from '../../data/report';

const SHOW_FIRST = 5;
const hostOf = (url: string) => url.replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0].replace(/^www\./, '');

export const CitationsPanel: React.FC<{ citations: Citation[]; filter: boolean | null; onFilter: (value: boolean | null) => void }> = ({ citations, filter, onFilter }) => {
  const [every, setEvery] = useState(false);
  const total = citations.length;
  const publicCount = citations.filter((c) => c.accessible).length;
  const privateCount = total - publicCount;
  const shown = citations
    .map((c, i) => ({ c, number: i + 1 }))
    .filter(({ c }) => filter === null || c.accessible === filter);
  const visible = every ? shown : shown.slice(0, SHOW_FIRST);

  if (total === 0) return <Text style={styles.empty}>No citations were detected in this manuscript.</Text>;

  const chip = (label: string, value: boolean | null, tone: 'indigo' | 'green' | 'amber') => {
    const on = filter === value;
    return (
      <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onFilter(value)} style={[styles.chip, on && styles[`chipOn_${tone}`]]}>
        <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.root}>
      <View style={styles.summary}>
        <View style={styles.total}>
          <Text style={styles.totalNum}>{total}</Text>
          <Text style={styles.totalLabel}>{total === 1 ? 'source' : 'sources'}</Text>
        </View>
        <View style={styles.legend}>
          <View style={styles.legendRow}>
            <View style={[styles.swatch, { backgroundColor: '#10B981' }]} />
            <Text style={styles.legendText}><Text style={[styles.legendBold, { color: '#047857' }]}>{`${publicCount} public`}</Text>{'\n'}<Text style={styles.legendSub}>Anyone can open them</Text></Text>
          </View>
          <View style={styles.legendRow}>
            <View style={[styles.swatch, { backgroundColor: '#F59E0B' }]} />
            <Text style={styles.legendText}><Text style={[styles.legendBold, { color: '#B45309' }]}>{`${privateCount} private`}</Text>{'\n'}<Text style={styles.legendSub}>Need a login, or have no link</Text></Text>
          </View>
        </View>
      </View>

      <View style={styles.chips}>
        {chip(`All ${total}`, null, 'indigo')}
        {chip(`Public ${publicCount}`, true, 'green')}
        {chip(`Private ${privateCount}`, false, 'amber')}
      </View>

      {visible.length === 0 ? (
        <Text style={styles.empty}>{filter ? 'No public sources.' : 'No private sources.'}</Text>
      ) : visible.map(({ c, number }) => {
        const host = c.url ? hostOf(c.url) : '';
        const open = c.accessible && !!c.url && !!host;
        return (
          <View key={number} style={styles.row}>
            <Text style={[styles.num, c.accessible ? styles.numPublic : styles.numPrivate]}>{number}</Text>
            <View style={styles.rowBody}>
              <Text style={styles.refText}>{c.text}</Text>
              {open ? (
                <Pressable accessibilityRole="link" onPress={() => Linking.openURL(c.url!).catch(() => undefined)} style={[styles.tag, styles.tagPublic]}>
                  <Text style={styles.tagTextPublic}>{`Open · ${host}`}</Text>
                </Pressable>
              ) : (
                <View style={[styles.tag, styles.tagPrivate]}>
                  <Text style={styles.tagTextPrivate}>{c.accessible ? 'Public' : c.status === 'no_link' ? 'Private · no public link' : 'Private · login or permission needed'}</Text>
                </View>
              )}
            </View>
          </View>
        );
      })}

      {shown.length > SHOW_FIRST ? (
        <Pressable accessibilityRole="button" onPress={() => setEvery((v) => !v)} style={styles.showAll}>
          <Text style={styles.showAllText}>{every ? 'Show fewer' : `Show all ${shown.length} sources`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  root: { gap: 10 },
  empty: { fontFamily: fonts.sans[600], fontSize: 13, lineHeight: 19, textAlign: 'center', color: brand.muted, paddingVertical: 18 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 16, borderRadius: 20, borderWidth: 1, borderColor: brand.line, backgroundColor: '#FFFFFF', padding: 16 },
  total: { width: 84, height: 84, borderRadius: 42, borderWidth: 8, borderColor: '#D9EFE7', alignItems: 'center', justifyContent: 'center' },
  totalNum: { fontFamily: fonts.sans[800], fontSize: 26, color: brand.ink },
  totalLabel: { fontFamily: fonts.sans[700], fontSize: 10.5, color: '#9A98AE' },
  legend: { flex: 1, minWidth: 0, gap: 10 },
  legendRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  swatch: { width: 12, height: 12, borderRadius: 3, marginTop: 3 },
  legendText: { flex: 1, fontFamily: fonts.sans[700], fontSize: 12.5, lineHeight: 17, color: brand.ink },
  legendBold: { fontFamily: fonts.sans[800] },
  legendSub: { fontFamily: fonts.sans[400], fontSize: 11.5, color: '#77758F' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderRadius: 999, borderWidth: 1.5, borderColor: '#E9E8F1', backgroundColor: '#FFFFFF', paddingHorizontal: 12, paddingVertical: 8 },
  chipOn_indigo: { borderColor: '#14132B', backgroundColor: '#14132B' },
  chipOn_green: { borderColor: '#047857', backgroundColor: '#047857' },
  chipOn_amber: { borderColor: '#B45309', backgroundColor: '#B45309' },
  chipText: { fontFamily: fonts.sans[800], fontSize: 12, color: brand.sub },
  chipTextOn: { color: '#FFFFFF' },
  row: { flexDirection: 'row', gap: 12, borderRadius: 16, borderWidth: 1, borderColor: '#E9E8F1', backgroundColor: '#FFFFFF', paddingHorizontal: 14, paddingVertical: 12 },
  num: { width: 26, height: 26, borderRadius: 9, textAlign: 'center', textAlignVertical: 'center', fontFamily: fonts.sans[800], fontSize: 12, lineHeight: 26, overflow: 'hidden' },
  numPublic: { backgroundColor: '#ECFDF5', color: '#047857' },
  numPrivate: { backgroundColor: '#FFFBEB', color: '#B45309' },
  rowBody: { flex: 1, minWidth: 0, gap: 8 },
  refText: { fontFamily: fonts.serif[400], fontSize: 13, lineHeight: 20, color: '#1F2937' },
  tag: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  tagPublic: { backgroundColor: '#ECFDF5' },
  tagPrivate: { backgroundColor: '#FFFBEB' },
  tagTextPublic: { fontFamily: fonts.sans[800], fontSize: 11.5, color: '#047857' },
  tagTextPrivate: { fontFamily: fonts.sans[800], fontSize: 11.5, color: '#B45309' },
  showAll: { paddingVertical: 10, alignItems: 'center' },
  showAllText: { fontFamily: fonts.sans[800], fontSize: 12.5, color: brand.primary },
});
