import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { brand } from '../../theme/brand';
import { fonts } from '../../theme/colors';

/** A check box drawn with text, so it needs no icon font. */
export function SelectBox({ checked, size = 20 }: { checked: boolean; size?: number }) {
  return (
    <View style={[styles.box, { width: size, height: size }, checked && styles.boxOn]}>
      {checked && <Text style={[styles.tick, { fontSize: size * 0.7 }]}>✓</Text>}
    </View>
  );
}

/** The sections of the paper, each with a check box: a ticked section is scanned, an unticked one is left out. */
export function SectionPicker({ names, chosen, onToggle, disabled }: { names: string[]; chosen: string[]; onToggle: (name: string) => void; disabled?: boolean }) {
  return (
    <View>
      {names.map((name, index) => {
        const on = chosen.includes(name);
        return (
          <Pressable key={`${name}-${index}`} onPress={() => !disabled && onToggle(name)} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !!disabled }} accessibilityLabel={`Scan ${name}`} style={styles.row}>
            <SelectBox checked={on} />
            <Text style={[styles.name, !on && styles.left]} numberOfLines={2}>{name}</Text>
            {!on && <Text style={styles.note}>Not scanned</Text>}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 6, borderWidth: 1.5, borderColor: brand.border, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  boxOn: { borderColor: brand.primary, backgroundColor: brand.primary },
  tick: { fontFamily: fonts.sans[800], color: '#FFFFFF' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: brand.border },
  name: { flex: 1, minWidth: 0, fontFamily: fonts.sans[600], fontSize: 14, color: brand.ink },
  left: { color: brand.muted, textDecorationLine: 'line-through' },
  note: { fontFamily: fonts.sans[400], fontSize: 11.5, color: brand.muted },
});
