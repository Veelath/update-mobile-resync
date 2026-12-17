import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { AreaGap } from '../../lib/areaCheck';
import { brand } from '../../theme/brand';
import { fonts } from '../../theme/colors';

/** The pre-scan notice: which score areas have nothing to compare, with one button that adds the recommended sections. */
export function AreaWarning({ gaps, recommended, onAdd, disabled }: { gaps: AreaGap[]; recommended: string[]; onAdd: (names: string[]) => void; disabled?: boolean }) {
  if (!gaps.length) return null;
  return (
    <View accessibilityRole="alert" style={styles.box} testID="area-warning">
      <Text style={styles.text}>
        <Text style={styles.bold}>Not checkable yet: </Text>
        {gaps.map(gap => gap.label).join(', ')}
      </Text>
      {recommended.length ? (
        <Pressable
          onPress={() => onAdd(recommended)}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={`Add ${recommended.join(', ')}`}
          style={[styles.addBtn, disabled && styles.off]}
        >
          <Text style={styles.addText}>{`+ Add ${recommended.join(', ')}`}</Text>
        </Pressable>
      ) : (
        // No single addition helps: say what each area is missing.
        gaps.map(gap => (
          <Text key={gap.key} style={styles.text}>{gap.need}</Text>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8, padding: 12, borderRadius: 12, backgroundColor: '#FFF7E6', borderWidth: 1, borderColor: '#F5D08A' },
  text: { fontFamily: fonts.sans[400], fontSize: 13, color: '#8A5A12', lineHeight: 18 },
  bold: { fontFamily: fonts.sans[800] },
  addBtn: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, borderWidth: 1, borderColor: brand.primary },
  addText: { fontFamily: fonts.sans[700], fontSize: 13, color: brand.primary },
  off: { opacity: 0.4 },
});
