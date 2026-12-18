import React, { useState } from 'react';
// Clipboard is still part of React Native 0.76; move to @react-native-clipboard/clipboard when React Native drops it
import { Clipboard, StyleSheet, Text, View, Pressable } from 'react-native';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import type { FixCard as FixCardData, FixItem, FixLevel } from '../../data/report';

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).trimEnd()}…` : text);

/** The tag's colour, as the website shows it: red for Critical, orange for Moderate, blue for Minor and suggestions. */
const TAG_INK: Record<FixLevel, string> = { Critical: '#E11D48', Moderate: '#EA580C', Minor: '#0284C7', Suggestion: '#0284C7' };

/** A card of the "To fix" list: the tag, the heading, one line on why, then each sentence to change, add or report.
 *  onShowPlacement scrolls the manuscript to the end of a section (or its start) for a missing link with no sentence; without it those buttons are hidden. */
/** Puts the suggested sentence, and only it, on the clipboard; why it settles the problem is shown apart, as on the website. */
const CopyRow: React.FC<{ item: FixItem }> = ({ item }) => {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <Pressable onPress={() => { Clipboard.setString(item.revision); setCopied(true); setTimeout(() => setCopied(false), 2000); }} accessibilityRole="button" accessibilityLiveRegion="polite" style={styles.showBtn}>
        <Text style={styles.showText}>{copied ? 'Copied' : 'Copy replacement'}</Text>
      </Pressable>
      {item.reason ? <Text style={styles.note}>{`Why this works: ${item.reason}`}</Text> : null}
    </>
  );
};

export const FixCard: React.FC<{
  card: FixCardData;
  onShowWhere: (item: FixItem) => void;
  onShowPlacement?: (section: string, placement: 'start' | 'end') => void;
}> = ({ card, onShowWhere, onShowPlacement }) => {
  const adds = card.items.filter((item) => item.kind === 'add');
  const link = card.missingLink;
  // As the website's list: "Show me where", numbered when two sentences of the card are in the same section.
  const whereLabel = (item: FixItem) => {
    const same = card.items.filter((other) => other.section === item.section);
    return same.length > 1 ? `Show me where (${same.indexOf(item) + 1})` : 'Show me where';
  };
  return (
    <View style={styles.card}>
      <Text style={[styles.tag, { color: TAG_INK[card.level] }]}>
        {card.total !== undefined && card.index !== undefined && card.total > 1 ? (
          <Text style={styles.count}>{`${card.index} of ${card.total} · `}</Text>
        ) : null}
        {card.tag}
      </Text>
      <Text style={styles.title}>{card.title}</Text>
      <Text style={styles.why}>{card.why}</Text>
      {card.cost ? <Text style={styles.cost}>{`Cost: ${card.cost}`}</Text> : null}
      {card.foundBy ? (
        <Text style={styles.foundBy}>
          <Text style={styles.foundByLabel}>Found by:</Text> {card.foundBy}
        </Text>
      ) : null}

      {link ? (
        <View style={styles.block}>
          <Text style={styles.stepLabel}>What to do</Text>
          <Text style={styles.body}>
            {`Add one sentence at the end of ${link.a} that says what ${link.b} covers next, or at the start of ${link.b} that says how it follows from ${link.a}.`}
          </Text>
          <Text style={styles.note}>No suggested sentence was written for this pair this time. Scan again to get one.</Text>
          {onShowPlacement ? (
            <View style={styles.linkButtons}>
              <Pressable onPress={() => onShowPlacement(link.sectionA, 'end')} accessibilityRole="button" accessibilityLabel={`Show me the end of ${link.a}`} style={styles.showBtn}>
                <Text style={styles.showText}>{`Show me the end of ${link.a}`}</Text>
              </Pressable>
              <Pressable onPress={() => onShowPlacement(link.sectionB, 'start')} accessibilityRole="button" accessibilityLabel={`Show me the start of ${link.b}`} style={styles.showBtn}>
                <Text style={styles.showText}>{`Show me the start of ${link.b}`}</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {card.items.map((item) => {
        const index = adds.indexOf(item);
        return (
          <View key={item.id} style={styles.block}>
            {item.kind === 'add' ? (
              <>
                <Text style={styles.stepLabel}>
                  {`${adds.length > 1 ? `Sentence ${index + 1} of ${adds.length}: ` : ''}add at the ${item.placement === 'start' ? 'beginning' : 'end'}${item.sectionLabel ? ` of ${item.sectionLabel}` : ''}`}
                </Text>
                <View style={styles.green}>
                  <Text style={styles.greenText}>{item.revision}</Text>
                </View>
                <CopyRow item={item} />
                {item.anchor ? (
                  <Text style={styles.note}>{`Goes ${item.placement === 'start' ? 'right before' : 'right after'} “${clip(item.anchor, 90)}”`}</Text>
                ) : null}
              </>
            ) : item.kind === 'note' ? (
              <>
                <Text style={styles.stepLabel}>{item.sectionLabel ? `In ${item.sectionLabel}:` : 'In your paper:'}</Text>
                {item.quote ? <Text style={styles.quote}>{`“${clip(item.quote, 200)}”`}</Text> : null}
                <Text style={styles.stepLabel}>What to do:</Text>
                <View style={styles.amber}>
                  <Text style={styles.amberText}>{item.revision}</Text>
                </View>
              </>
            ) : (
              <>
                <Text style={styles.stepLabel}>{item.sectionLabel ? `In ${item.sectionLabel}, change:` : 'Change:'}</Text>
                {item.quote ? <Text style={styles.quote}>{`“${clip(item.quote, 200)}”`}</Text> : null}
                <Text style={styles.stepLabel}>To:</Text>
                <View style={styles.green}>
                  <Text style={styles.greenText}>{item.revision}</Text>
                </View>
                <CopyRow item={item} />
              </>
            )}
            {item.quote || item.kind === 'add' ? (
              <Pressable onPress={() => onShowWhere(item)} accessibilityRole="button" accessibilityLabel={whereLabel(item)} style={styles.showBtn}>
                <Text style={styles.showText}>{whereLabel(item)}</Text>
              </Pressable>
            ) : null}
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    gap: 14,
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: brand.line,
    backgroundColor: '#FFFFFF',
  },
  tag: { fontFamily: fonts.sans[800], fontSize: 12 },
  title: { fontFamily: fonts.sans[800], fontSize: 19, lineHeight: 25, letterSpacing: -0.28, color: brand.ink },
  why: { fontFamily: fonts.sans[400], fontSize: 14.5, lineHeight: 22, color: '#4B5275' },
  cost: { fontFamily: fonts.sans[700], fontSize: 12, lineHeight: 17, color: '#92400E' },
  foundBy: { fontFamily: fonts.sans[400], fontSize: 11.5, lineHeight: 16, color: '#6B7280' },
  foundByLabel: { fontFamily: fonts.sans[600], color: '#4B5563' },
  count: { color: '#6B7280' },
  linkButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 4 },
  block: { gap: 9, paddingTop: 14, borderTopWidth: 1, borderTopColor: brand.softLine },
  stepLabel: { fontFamily: fonts.sans[800], fontSize: 12.5, lineHeight: 18, color: brand.ink },
  body: { fontFamily: fonts.sans[400], fontSize: 14, lineHeight: 21, color: '#303746' },
  note: { fontFamily: fonts.sans[400], fontSize: 12.5, lineHeight: 18, color: '#6B7280' },
  quote: {
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#F6F7FB',
    fontFamily: fonts.serif[400],
    fontSize: 13,
    lineHeight: 20,
    color: '#374151',
  },
  green: {
    paddingVertical: 11,
    paddingLeft: 15,
    paddingRight: 13,
    borderRadius: 14,
    borderLeftWidth: 4,
    borderLeftColor: '#10B981',
    backgroundColor: '#ECFBF3',
  },
  greenText: { fontFamily: fonts.serif[400], fontSize: 14.5, lineHeight: 23, color: '#10311F' },
  amber: {
    paddingVertical: 11,
    paddingLeft: 15,
    paddingRight: 13,
    borderRadius: 14,
    borderLeftWidth: 4,
    borderLeftColor: '#F59E0B',
    backgroundColor: '#FFFBEB',
  },
  amberText: { fontFamily: fonts.sans[400], fontSize: 14, lineHeight: 22, color: '#4A3407' },
  showBtn: {
    alignSelf: 'flex-start',
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: brand.border,
    justifyContent: 'center',
  },
  showText: { fontFamily: fonts.sans[800], fontSize: 13.5, color: brand.primary },
});
