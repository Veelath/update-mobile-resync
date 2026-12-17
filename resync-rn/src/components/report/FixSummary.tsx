// The top of "To fix" (design "5 · Report", the website's FixSummary): how many things there are and what fixing them is worth.
// NothingToFix is the empty state of the same tab, with Resy.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import { ResyMascot } from '../resy/ResyMascot';

export const FixSummary: React.FC<{ count: number; score: number; lost: number }> = ({ count, score, lost }) => {
  if (!count) return null;
  return (
    <View style={styles.box}>
      <View style={styles.text}>
        <Text style={styles.title}>{`${count} ${count === 1 ? 'thing' : 'things'} to fix`}</Text>
        {lost > 0 ? (
          <Text style={styles.sub}>
            {`Fix ${count === 1 ? 'it' : 'them all'} to go from `}<Text style={styles.bold}>{score}</Text>{' to '}
            <Text style={[styles.bold, styles.green]}>{Math.min(100, score + lost)}</Text>{'.'}
          </Text>
        ) : null}
      </View>
      <ResyMascot width={50} score={score} />
    </View>
  );
};

export const NothingToFix: React.FC<{ pairs: number }> = ({ pairs }) => (
  <View style={styles.empty}>
    <ResyMascot width={92} score={100} />
    <Text style={styles.emptyTitle}>Nothing to fix!</Text>
    {pairs > 0 ? <Text style={styles.emptySub}>{`All ${pairs} ${pairs === 1 ? 'pair lines up' : 'pairs line up'}.`}</Text> : null}
  </View>
);

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, borderWidth: 1, borderColor: '#DFE4F2', backgroundColor: '#F4F6FC', paddingVertical: 12, paddingHorizontal: 14 },
  text: { flex: 1, minWidth: 0 },
  title: { fontFamily: fonts.sans[800], fontSize: 15, color: brand.ink },
  sub: { marginTop: 2, fontFamily: fonts.sans[400], fontSize: 12.5, lineHeight: 18, color: '#5C5A74' },
  bold: { fontFamily: fonts.sans[800], color: brand.ink },
  green: { color: '#047857' },
  empty: { alignItems: 'center', gap: 10, borderRadius: 24, borderWidth: 1, borderColor: brand.line, backgroundColor: '#FFFFFF', paddingVertical: 28, paddingHorizontal: 20 },
  emptyTitle: { fontFamily: fonts.sans[800], fontSize: 18, color: brand.ink },
  emptySub: { fontFamily: fonts.sans[400], fontSize: 13.5, lineHeight: 20, textAlign: 'center', color: '#5C5A74' },
});
