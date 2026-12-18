import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { BackendScanResult, DimensionBreakdown, DimensionName, LedgerRow } from '../../data/scans';
import { CATEGORY_ORDER, hasNoScore, scoringVersionNote, wholePercent } from '../../data/traceability';
import { sectionDisplayName } from '../../data/report';
import { coverageLine, deductionsOf, ledgerOf, pointsLostOf, scoreNotes } from '../../data/ledger';
import { fonts } from '../../theme/colors';

type Props = {
  result: BackendScanResult;
  breakdown: DimensionBreakdown;
  onClose: () => void;
  /** Opens one area's own pop-up. */
  onArea: (name: DimensionName) => void;
};

const Line: React.FC<{ label: string; value: string; strong?: boolean }> = ({ label, value, strong }) => (
  <View style={[styles.row, strong && styles.rowStrong]}>
    <Text style={[styles.rowLabel, strong && styles.rowStrongText]}>{label}</Text>
    <Text style={[styles.rowValue, strong && styles.rowStrongText]}>{value}</Text>
  </View>
);

/** Tap the score ring. One Overall Score (the report has a pairing ledger): the points taken off, one line per problem. Older reports: the four areas, their average, any cap and the final score. Every number is read from the report. */
export const OverallExplainer: React.FC<Props> = ({ result, breakdown, onClose, onArea }) => {
  const ledger = ledgerOf(result);
  if (ledger) return <LedgerExplainer result={result} ledger={ledger} onClose={onClose} />;
  const noScore = hasNoScore(result, breakdown);
  const cap = result.scoring?.score_cap;
  const final = Math.round(result.overall_coherence_score);
  const applicable = CATEGORY_ORDER.filter(({ name }) => typeof breakdown[name]?.score === 'number');
  const values = applicable.map(({ name }) => breakdown[name].score as number);
  const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  // The backend's own uncapped score when the report has it. Otherwise the average rounded up, and at most 99 when an area lost points
  // (the backend never shows 100 for a paper that lost any point).
  const rounded = average == null ? null : Math.ceil(Number(average.toFixed(6)));
  const fallback = rounded == null ? null : values.some((value) => value < 100) ? Math.min(rounded, 99) : rounded;
  const uncapped = cap?.uncapped ?? fallback;
  const ceilingOf = (grade: string, fallbackCeiling: number) => result.scoring?.caps?.find((c) => c.grade === grade)?.ceiling ?? fallbackCeiling;
  const version = scoringVersionNote(result).text;

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => {}} accessibilityViewIsModal>
          <View style={styles.head}>
            <Text style={styles.title}>{noScore ? 'No score' : `Overall score: ${final}`}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <Text style={styles.close}>Close</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            {noScore ? (
              <Text style={styles.text}>Nothing in this paper could be compared and scored, for example because every section was too short. There is no score to explain.</Text>
            ) : (
              <>
                <Text style={styles.hint}>Tap an area to see the pairs behind it.</Text>
                {CATEGORY_ORDER.map(({ name, label }) => {
                  const entry = breakdown[name];
                  const applies = typeof entry?.score === 'number';
                  return (
                    <Pressable
                      key={name}
                      disabled={!applies}
                      onPress={() => onArea(name)}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: !applies }}
                      style={styles.row}
                    >
                      <Text style={[styles.rowLabel, !applies && styles.muted]}>{label}</Text>
                      <Text style={applies ? styles.rowValue : styles.notCounted}>
                        {applies ? `${wholePercent(entry.score as number)}%` : `not counted: ${entry?.na_reason?.replace(/^Not applicable:\s*/, '') ?? 'does not apply'}`}
                      </Text>
                    </Pressable>
                  );
                })}
                {average != null && uncapped != null && (
                  <Line
                    label={`Average of ${values.length} ${values.length === 1 ? 'area' : 'areas'}, rounded up`}
                    value={`(${values.map((value) => wholePercent(value)).join(' + ')}) ÷ ${values.length} → ${uncapped}`}
                  />
                )}
                <Line
                  label="Cap"
                  value={cap?.applied
                    ? `at most ${cap.ceiling}: ${cap.grade} finding in ${cap.pairs.join(', ')}`
                    : cap?.grade ? `none needed (already at or below ${cap.ceiling})` : 'none (no Critical or Moderate finding)'}
                />
                <Line label="Final score" value={String(final)} strong />
                <Text style={styles.hint}>
                  {`Any Critical finding caps the score at ${ceilingOf('Critical', 69)} and any Moderate finding at ${ceilingOf('Moderate', 84)}, whatever the other checks earned.`}
                </Text>
              </>
            )}
            <Text style={styles.version}>{version}</Text>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

/** The explainer of a report with one Overall Score: starts at 100, each problem's points, the final score and what could change it. */
const LedgerExplainer: React.FC<{ result: BackendScanResult; ledger: LedgerRow[]; onClose: () => void }> = ({ result, ledger, onClose }) => {
  const noScore = !!result.scoring?.no_score;
  const final = Math.round(result.overall_coherence_score);
  const problems = deductionsOf(ledger);
  const coverage = coverageLine(result);
  const version = scoringVersionNote(result).text;
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => {}} accessibilityViewIsModal>
          <View style={styles.head}>
            <View style={styles.titleBlock}>
              <Text style={styles.title}>{noScore ? 'No score' : `Overall score: ${final}`}</Text>
              {coverage ? <Text style={styles.subtitle}>{coverage}</Text> : null}
            </View>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <Text style={styles.close}>Close</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            {noScore ? (
              <Text style={styles.text}>Nothing in this paper could be compared and scored, for example because every section was too short. There is no score to explain.</Text>
            ) : (
              <>
                <Text style={styles.hint}>Starts at 100. Each confirmed problem takes points off: Critical 15, Moderate 5, Minor 1.</Text>
                {problems.length ? problems.map((row) => (
                  <View key={`${row.order}-${row.section_a}-${row.section_b}`} style={styles.row}>
                    <View style={styles.rowText}>
                      <Text style={styles.rowLabel}>{`${sectionDisplayName(row.section_a, result.manuscript_sections)} ↔ ${sectionDisplayName(row.section_b, result.manuscript_sections)}`}</Text>
                      <Text style={styles.rowSub}>{row.severity ?? ''}</Text>
                    </View>
                    <Text style={styles.rowLost}>{`−${row.points}`}</Text>
                  </View>
                )) : (
                  <View style={styles.row}>
                    <Text style={styles.rowLabel}>No problem found</Text>
                    <Text style={styles.rowValue}>−0</Text>
                  </View>
                )}
                <Line label={noScore ? 'Points taken off so far' : 'Final score'} value={noScore ? `−${pointsLostOf(result)}` : String(final)} strong />
                {scoreNotes(result).map((note) => <Text key={note} style={styles.note}>{note}</Text>)}
                <Text style={styles.hint}>Point values are Resync’s own choice, not yet validated by experts.</Text>
              </>
            )}
            <Text style={styles.version}>{version}</Text>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  titleBlock: { flexShrink: 1, gap: 2 },
  subtitle: { fontFamily: fonts.sans[700], fontSize: 12, color: '#6B6890' },
  rowText: { flexShrink: 1, gap: 2 },
  rowSub: { fontFamily: fonts.sans[400], fontSize: 11.5, color: '#6B6890' },
  rowLost: { fontFamily: fonts.sans[800], fontSize: 13, color: '#BE123C' },
  note: { marginTop: 8, borderRadius: 10, backgroundColor: '#FFFBEB', paddingVertical: 8, paddingHorizontal: 10, fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 17, color: '#92400E' },
  scrim: { flex: 1, justifyContent: 'center', padding: 10, backgroundColor: 'rgba(11,10,46,0.5)' },
  card: { maxHeight: '90%', borderRadius: 18, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, padding: 18, paddingBottom: 8 },
  title: { flexShrink: 1, fontFamily: fonts.sans[800], fontSize: 17, color: '#1A0F4B' },
  close: { fontFamily: fonts.sans[700], fontSize: 14, color: '#6B6890' },
  body: { paddingHorizontal: 18, paddingBottom: 18 },
  text: { fontFamily: fonts.sans[400], fontSize: 13, lineHeight: 19, color: '#303746' },
  hint: { marginTop: 8, fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 17, color: '#6B6890' },
  version: { marginTop: 12, fontFamily: fonts.sans[400], fontSize: 11, lineHeight: 16, color: '#8A87A8' },
  row: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#EEEDFB', paddingVertical: 9 },
  rowStrong: { paddingTop: 12 },
  rowLabel: { flexShrink: 1, fontFamily: fonts.sans[700], fontSize: 13, color: '#1A0F4B' },
  rowValue: { flexShrink: 1, textAlign: 'right', fontFamily: fonts.sans[800], fontSize: 13, color: '#1A0F4B' },
  rowStrongText: { fontSize: 15 },
  notCounted: { flexShrink: 1, textAlign: 'right', fontFamily: fonts.sans[700], fontSize: 12, color: '#6B6890' },
  muted: { color: '#6B6890' },
});
