// NothingToFix: the empty state of "To fix", with Resy. (The website removed its "N things to fix" summary box, 2026-12-18.)
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import { ResyMascot } from '../resy/ResyMascot';

export const NothingToFix: React.FC<{ pairs: number }> = ({ pairs }) => (
  <View style={styles.empty}>
    <ResyMascot width={92} score={100} />
    <Text style={styles.emptyTitle}>Nothing to fix!</Text>
    {pairs > 0 ? <Text style={styles.emptySub}>{`All ${pairs} ${pairs === 1 ? 'pair lines up' : 'pairs line up'}.`}</Text> : null}
  </View>
);

const styles = StyleSheet.create({
  empty: { alignItems: 'center', gap: 10, borderRadius: 24, borderWidth: 1, borderColor: brand.line, backgroundColor: '#FFFFFF', paddingVertical: 28, paddingHorizontal: 20 },
  emptyTitle: { fontFamily: fonts.sans[800], fontSize: 18, color: brand.ink },
  emptySub: { fontFamily: fonts.sans[400], fontSize: 13.5, lineHeight: 20, textAlign: 'center', color: '#5C5A74' },
});
