import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { BackendScanResult, DimensionEntry, DimensionName, ManuscriptFlowPair, TraceCheck } from '../../data/scans';
import { sectionDisplayName } from '../../data/report';
import { areaFormula, fixedCost, pointsOverChecks } from '../../data/traceability';
import { areaPercent, areaValue, creditFormula, decimalFormula, fmtCredit, lostPoints2, lostReason, trim2, weakLinkRule } from '../../data/areaDecimals';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';

type Kind = 'flow' | 'cross';
type Row = { pair: ManuscriptFlowPair; check: TraceCheck };

/** One counted check: the two parts, what it lost in whole points (one colour), and (for parts that must agree) the pairs it also stands for. */
function PairLine({ pair, check, kind, nameOf, alsoCovers, fixed }: { pair: ManuscriptFlowPair; check: TraceCheck; kind: Kind; nameOf: (value: string) => string; alsoCovers: ManuscriptFlowPair[]; fixed: boolean }) {
  const credit = check.credit ?? 0;
  const cost = check.category_points_lost ?? 0;
  const result = fixed
    ? cost > 0.005 ? { text: lostPoints2(cost), tone: styles.pillAmber } : { text: 'No problem', tone: styles.pillGreen }
    : { text: `${fmtCredit(credit)} of 1.0`, tone: credit >= 1 ? styles.pillGreen : styles.pillAmber };
  return (
    <View style={styles.pairRow}>
      <View style={styles.flex1}>
        <Text style={styles.pairNames}>{`${nameOf(pair.section_a)} ${kind === 'cross' ? '↔' : '→'} ${nameOf(pair.section_b)}`}</Text>
        {!fixed && lostReason(check) ? <Text style={styles.pairRule}>{lostReason(check)}</Text> : null}
        {alsoCovers.length > 0 && <Text style={styles.pairAlso}>{`Also stands for ${alsoCovers.length} similar ${alsoCovers.length === 1 ? 'pair' : 'pairs'}`}</Text>}
      </View>
      <Text style={[styles.pill, result.tone]}>{result.text}</Text>
    </View>
  );
}

type Props = {
  name: DimensionName;
  label: string;
  description: string;
  color: string;
  entry: DimensionEntry;
  result: BackendScanResult;
  onClose: () => void;
};

/** Tap an area card: how its score was made. Every number is read from the report; nothing is calculated a second time. */
export const AreaExplainer: React.FC<Props> = ({ name, label, description, color, entry, result, onClose }) => {
  const [open, setOpen] = useState<Record<Kind, boolean>>({ flow: false, cross: false });
  const sections = result.manuscript_sections ?? [];
  const nameOf = (value: string) => sectionDisplayName(value, sections);
  const score = typeof entry.score === 'number' ? entry.score : null;
  const rows: Row[] = (result.manuscript_flow ?? [])
    .map((pair) => ({ pair, check: pair.score_trace?.checks?.[name] }))
    .filter((row): row is Row => !!row.check);
  const flowRows = rows.filter((row) => row.check.kind === 'flow' && (row.check.counted || row.check.represented_by));
  const crossRows = rows.filter((row) => row.check.kind === 'cross' && (row.check.counted || row.check.represented_by));
  const skipped = rows.filter((row) => !row.check.counted && !row.check.represented_by);
  // Only counted checks are listed; a pair represented by another (same roles) is folded into that pair's line.
  const flowChecks = flowRows.filter((row) => row.check.counted);
  const crossChecks = crossRows.filter((row) => row.check.counted);
  const counted = [...flowChecks, ...crossChecks];
  const fixed = fixedCost(entry);
  // With fixed costs every problem costs, also one found in a far-apart pair that its group's representative stands for.
  const lost = fixed ? rows.filter((row) => (row.check.category_points_lost ?? 0) > 0.005) : counted.filter((row) => (row.check.credit ?? 0) < 1);
  const coveredBy = (pair: ManuscriptFlowPair) => crossRows.filter((row) => row.check.represented_by === `P${pair.order}`).map((row) => row.pair);
  const n = entry.flow?.items ?? 0;
  const g = entry.cross?.items ?? 0;
  const farPairs = entry.cross?.pairs ?? g;
  const total = entry.points?.total ?? (n + g);
  const missingLink = (entry.deductions ?? []).some((d) => d.severity === 'Missing link');
  const current = pointsOverChecks(entry);
  const formula = (current ? creditFormula(entry) : null) ?? decimalFormula(entry) ?? areaFormula(entry);
  const older = !fixed && !current;

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => {}} accessibilityViewIsModal>
          <View style={styles.head}>
            <View style={styles.flex1}>
              <View style={styles.titleRow}>
                <View style={[styles.dot, { backgroundColor: color }]} />
                <Text style={styles.title}>{`${label}: ${score === null ? 'n/a' : areaPercent(entry)}%`}</Text>
              </View>
              <Text style={styles.what}><Text style={styles.whatBold}>What it checks:</Text>{` ${description}`}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <Text style={styles.close}>Close</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            <View style={styles.box}>
              <Text style={styles.boxTitle}>Where this score comes from</Text>
              <Text style={styles.line}>
                <Text style={styles.strong}>{n}</Text>
                {` ${n === 1 ? 'Neighbor Pair' : 'Neighbor Pairs'} `}
                <Text style={styles.muted}>(each part with the one right after it)</Text>
              </Text>
              <Text style={styles.line}>
                <Text style={styles.strong}>{g}</Text>
                {` ${g === 1 ? 'check' : 'checks'} of Cross-Section Pairs `}
                <Text style={styles.muted}>{farPairs > g ? `(${farPairs} pairs; pairs of the same two kinds of part count once)` : '(such as your objective and the Conclusion)'}</Text>
              </Text>
              {skipped.length > 0 && (
                <Text style={styles.muted}>
                  {`${skipped.length} ${skipped.length === 1 ? 'pair was' : 'pairs were'} not counted here: ${name === 'evidence_consistency' ? 'no numbers to compare' : 'too little to judge'}.`}
                </Text>
              )}

              {fixed ? (
                <Text style={styles.line}>
                  {'The area starts at '}
                  <Text style={styles.strong}>100</Text>
                  {'. Every problem found costs a fixed amount, however long the paper is: '}
                  <Text style={styles.strong}>Critical −30, Moderate −15, Minor −5</Text>
                  {missingLink ? '. A missing link between two neighbouring parts costs −3 (at most 3 are charged).' : '.'}
                </Text>
              ) : current ? (
                <View style={styles.rule}>
                  <Text style={styles.line}>
                    {'The area is worth '}
                    <Text style={styles.strong}>{`${total} ${total === 1 ? 'point' : 'points'}`}</Text>
                    {`: each of its ${total} ${total === 1 ? 'check' : 'checks'} earns up to 1 point.`}
                  </Text>
                  <View style={styles.legend}>
                    {([['1.0', 'Perfect'], ['0.5', 'Minor'], ['0.25', 'Moderate'], ['0.0', 'Critical']] as const).map(([value, word]) => (
                      <Text key={value} style={styles.legendItem}>
                        <Text style={styles.strong}>{value}</Text>
                        {` = ${word}`}
                      </Text>
                    ))}
                  </View>
                  <Text style={styles.line}>{weakLinkRule(result.scoring?.scoring_version)}</Text>
                </View>
              ) : (
                <Text style={styles.line}>
                  {'The area has '}
                  <Text style={styles.strong}>100 points</Text>
                  {`, shared equally by its ${total} ${total === 1 ? 'check' : 'checks'}`}
                  {total > 1 ? ` (about ${trim2(100 / total)} each)` : ''}
                  {'. A check loses nothing when the parts agree, half its share for a small difference, three quarters for a mismatch and all of it for a serious one. Two neighbouring parts the model rates below 50% in this area are weakly connected and lose most of their share.'}
                </Text>
              )}

              {formula && <Text style={styles.formula}>{formula}</Text>}
              {older && <Text style={styles.muted}>Older report: the two kinds of checks counted for half each.</Text>}
              <View style={styles.bar} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: score ?? 0 }}>
                <View style={[styles.barFill, { width: `${score === null ? 0 : areaValue(entry)}%`, backgroundColor: color }]} />
              </View>
              {!!entry.estimated && (
                <Text style={styles.estimated}>
                  {`${entry.estimated} ${entry.estimated === 1 ? 'pair is' : 'pairs are'} estimated. `}
                  {`The AI review of ${entry.estimated === 1 ? 'this pair' : 'these pairs'} did not finish, so ${entry.estimated === 1 ? 'its' : 'their'} points come from the model's rating alone. This is not a problem in your paper. Scan again later for a full check. ${entry.estimated === 1 ? 'The pair is' : 'The pairs are'} marked "estimated" in the list below.`}
                </Text>
              )}
            </View>

            {rows.length > 0 && (
              <>
                {lost.length > 0 && (
                  <View>
                    <Text style={styles.sectionLabel}>{`Where points were lost (${lost.length})`}</Text>
                    {lost.map(({ pair, check }) => (
                      <PairLine key={pair.order} pair={pair} check={check} kind={check.kind === 'cross' ? 'cross' : 'flow'} nameOf={nameOf} alsoCovers={coveredBy(pair)} fixed={fixed} />
                    ))}
                  </View>
                )}
                {lost.length === 0 && (
                  <Text style={styles.okBox}>{fixed ? 'No problem was found in this area.' : 'No check in this area lost points.'}</Text>
                )}
                {counted.length > 0 && (
                  <Text style={styles.muted}>
                    {`All ${counted.length} checks, by kind. Parts far apart that play the same roles (for example the abstract and each results part) count as one check, at the lowest result, so one problem is not counted many times.`}
                  </Text>
                )}
                {([['Neighbor Pairs', flowChecks, 'flow'], ['Cross-Section Pairs', crossChecks, 'cross']] as const).map(([title, list, kind]) => {
                  if (list.length === 0) return null;
                  const lostHere = list.filter((row) => (row.check.credit ?? 0) < 1).length;
                  const status = lostHere ? `${lostHere} ${lostHere === 1 ? 'pair' : 'pairs'} lost points` : fixed ? 'no problems' : 'no points lost';
                  return (
                    <View key={kind} style={styles.collapse}>
                      <Pressable
                        onPress={() => setOpen((previous) => ({ ...previous, [kind]: !previous[kind] }))}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: open[kind] }}
                        style={styles.collapseHead}
                      >
                        <Text style={styles.collapseTitle}>{`${title} (${list.length})`}</Text>
                        <Text style={[styles.collapseStatus, { color: lostHere ? '#B45309' : '#047857' }]}>{status}</Text>
                        <Text style={styles.chevron}>{open[kind] ? '▴' : '▾'}</Text>
                      </Pressable>
                      {open[kind] && list.map(({ pair, check }) => (
                        <PairLine key={pair.order} pair={pair} check={check} kind={kind} nameOf={nameOf} alsoCovers={kind === 'cross' ? coveredBy(pair) : []} fixed={fixed} />
                      ))}
                    </View>
                  );
                })}
              </>
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1, minWidth: 0 },
  scrim: { flex: 1, justifyContent: 'center', padding: 10, backgroundColor: 'rgba(11,10,46,0.5)' },
  card: { maxHeight: '90%', borderRadius: 18, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 18, paddingBottom: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  title: { flexShrink: 1, fontFamily: fonts.sans[800], fontSize: 17, color: '#1A0F4B' },
  what: { marginTop: 6, fontFamily: fonts.sans[400], fontSize: 12.5, lineHeight: 18, color: brand.sub },
  whatBold: { fontFamily: fonts.sans[700], color: '#1A0F4B' },
  close: { fontFamily: fonts.sans[700], fontSize: 14, color: '#6B6890' },
  body: { paddingHorizontal: 18, paddingBottom: 18, gap: 12 },
  box: { borderRadius: 14, backgroundColor: '#F6F7FB', padding: 14, gap: 6 },
  boxTitle: { fontFamily: fonts.sans[800], fontSize: 14, color: '#1A0F4B' },
  line: { fontFamily: fonts.sans[400], fontSize: 13, lineHeight: 19, color: brand.ink },
  strong: { fontFamily: fonts.sans[800], color: '#1A0F4B' },
  muted: { fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 17, color: '#6B6890' },
  rule: { gap: 6 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 2 },
  legendItem: { width: '50%', fontFamily: fonts.sans[400], fontSize: 13, lineHeight: 19, color: brand.ink },
  formula: { marginTop: 4, fontFamily: fonts.sans[800], fontSize: 15, color: '#1A0F4B' },
  bar: { marginTop: 6, height: 10, borderRadius: 5, backgroundColor: '#E6E5EE', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 5 },
  estimated: { marginTop: 6, borderRadius: 10, backgroundColor: '#FFFBEB', padding: 10, fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 17, color: '#78350F' },
  sectionLabel: { marginBottom: 2, fontFamily: fonts.sans[800], fontSize: 11, letterSpacing: 0.6, color: '#6B6890', textTransform: 'uppercase' },
  okBox: { borderRadius: 10, backgroundColor: '#ECFDF5', padding: 10, fontFamily: fonts.sans[700], fontSize: 12.5, color: '#065F46' },
  pairRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#EEEDFB' },
  pairNames: { fontFamily: fonts.sans[800], fontSize: 12.5, color: '#1A0F4B' },
  pairRule: { marginTop: 2, fontFamily: fonts.sans[400], fontSize: 11.5, lineHeight: 16, color: '#6B6890' },
  pairAlso: { marginTop: 2, fontFamily: fonts.sans[400], fontSize: 11.5, color: '#8A87A8' },
  pill: { overflow: 'hidden', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, fontFamily: fonts.sans[800], fontSize: 11 },
  pillGreen: { backgroundColor: '#ECFDF5', color: '#047857' },
  pillAmber: { backgroundColor: '#FFFBEB', color: '#92400E' },
  collapse: { borderRadius: 12, borderWidth: 1, borderColor: '#E3E1FA', paddingHorizontal: 12 },
  collapseHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  collapseTitle: { flex: 1, fontFamily: fonts.sans[800], fontSize: 12.5, color: '#1A0F4B' },
  collapseStatus: { fontFamily: fonts.sans[700], fontSize: 11 },
  chevron: { fontFamily: fonts.sans[700], fontSize: 13, color: '#2B25C8' },
});
