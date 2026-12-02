import React from 'react';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import type { FixCard as FixCardData, FixItem, FixLevel } from '../../data/report';

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).trimEnd()}…` : text);

/** The tag's colour, as the website shows it: red for Critical, orange for Moderate, blue for Minor and suggestions. */
const TAG_INK: Record<FixLevel, string> = { Critical: '#E11D48', Moderate: '#EA580C', Minor: '#0284C7', Suggestion: '#0284C7' };

/** A card of the "To fix" list: the tag, the heading, one line on why, then each sentence to change, add or report.
 *  onShowPlacement scrolls the manuscript to the end of a section (or its start) for a missing link with no sentence; without it those buttons are hidden. */
export const FixCard: React.FC<{
  card: FixCardData;
  onShowWhere: (item: FixItem) => void;
  onShowPlacement?: (section: string, placement: 'start' | 'end') => void;
}> = ({ card, onShowWhere, onShowPlacement }) => {
  const adds = card.items.filter((item) => item.kind === 'add');
  const link = card.missingLink;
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
      {card.areaNotes?.length ? (
        <View style={styles.areaBox}>
          <Text style={styles.areaTitle}>Why points were lost, area by area</Text>
          {card.areaNotes.map((note) => (
            <View key={note.name} style={styles.areaNote}>
              <Text style={styles.areaHead}>
                {note.label}
                <Text style={styles.areaMeta}>{` \u00b7 ${note.credit}${note.points ? `, ${note.points}` : ''}`}</Text>
              </Text>
              <Text style={styles.areaText}>{`${note.reason} ${note.label} checks ${note.measures}.`}</Text>
              <Text style={styles.areaText}>
                <Text style={styles.areaLabel}>What is lacking:</Text>
                {` ${note.lacking}. `}
                <Text style={styles.areaLabel}>To improve:</Text>
                {` ${note.improve}.`}
              </Text>
            </View>
          ))}
          {card.areaTogether ? <Text style={styles.areaText}>{card.areaTogether}</Text> : null}
        </View>
      ) : null}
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
              </>
            )}
            <Pressable onPress={() => onShowWhere(item)} accessibilityRole="button" accessibilityLabel="Show me where" style={styles.showBtn}>
              <Text style={styles.showText}>Show me where</Text>
            </Pressable>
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
  areaBox: { gap: 8, borderRadius: 12, backgroundColor: '#F6F7FB', padding: 12 },
  areaTitle: { fontFamily: fonts.sans[800], fontSize: 12, color: '#1A0F4B' },
  areaNote: { gap: 2 },
  areaHead: { fontFamily: fonts.sans[800], fontSize: 12, color: '#1A0F4B' },
  areaMeta: { fontFamily: fonts.sans[400], color: '#6B7280' },
  areaText: { fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 17, color: '#374151' },
  areaLabel: { fontFamily: fonts.sans[700], color: '#1F2937' },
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
