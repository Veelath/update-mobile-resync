// The parts of the report page for reports scored with fixed costs: the "To fix" cards, the "What we checked" tab,
// and an area's score explained in its popover and step-by-step view. The words come from data/reportView.ts.
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import { LineIcon } from '../LineIcon';
import { NoticeHost } from '../NoticeHost';
import type { ReportRecommendation, ScoreCategory } from '../../data/report';
import type { BackendScanResult } from '../../data/scans';
import { areaFormula } from '../../data/traceability';
import {
  CheckRow,
  PairGroup,
  checkedPairs,
  checksByKind,
  costRule,
  groupSummary,
  lostPoints,
  lostTotal,
  nameCase,
  problemSummary,
  scoreBasis,
  tracedObjectives,
} from '../../data/reportView';

const fmt = (value: number) => String(Number(value.toFixed(2)));
const ANCHOR_CHARS = 80;
const clip = (text: string) => (text.length > ANCHOR_CHARS ? `${text.slice(0, ANCHOR_CHARS).trimEnd()}…` : text);

// --------------------------------------------------------------- To fix

type FixCardProps = { rec: ReportRecommendation; index: number; total: number; onShow: () => void };

/** One finding to fix: what is wrong, which check found it, and each sentence to add with where it goes. */
export const FixCard: React.FC<FixCardProps> = ({ rec, index, total, onShow }) => {
  const steps = rec.steps ?? [];
  return (
    <View style={styles.fx}>
      <Text style={styles.fxKicker}>
        {index} of {total}
        {rec.severity ? <Text style={styles.fxSeverity}> · {rec.severity}</Text> : null}
      </Text>
      <Text style={styles.fxTitle}>{rec.heading ?? rec.title}</Text>
      {!!rec.description && rec.description !== rec.heading && <Text style={styles.fxDesc}>{rec.description}</Text>}
      {!!rec.foundBy && (
        <Text style={styles.fxFound}>
          <Text style={styles.fxFoundBold}>Found by:</Text> {rec.foundBy}
        </Text>
      )}
      {steps.length ? (
        steps.map((step, i) => (
          <View key={i} style={styles.fxStep}>
            <View style={styles.fxRule} />
            <Text style={styles.fxStepLabel}>
              Sentence {i + 1} of {steps.length}: add at the {step.placement === 'start' ? 'beginning' : 'end'} of {nameCase(step.section ?? rec.from)}
            </Text>
            <View style={styles.fxQuote}>
              <Text style={styles.fxQuoteText}>{step.sentence}</Text>
            </View>
            <Text style={styles.fxWhere}>
              {step.anchor
                ? `Goes right ${step.placement === 'start' ? 'before' : 'after'} “${clip(step.anchor)}”`
                : `Goes right ${step.placement === 'start' ? 'before the first' : 'after the last'} sentence of ${nameCase(step.section ?? rec.from)}`}
            </Text>
            <Pressable onPress={onShow} style={styles.fxShow} accessibilityRole="button">
              <Text style={styles.fxShowText}>Show me where</Text>
            </Pressable>
          </View>
        ))
      ) : (
        <View style={styles.fxStep}>
          <View style={styles.fxRule} />
          <Text style={styles.fxStepLabel}>Change this in {nameCase(rec.where)}</Text>
          {!!rec.highlight && <Text style={styles.fxOriginal}>{rec.highlight}</Text>}
          <View style={styles.fxQuote}>
            <Text style={styles.fxQuoteText}>{rec.sentences}</Text>
          </View>
          <Pressable onPress={onShow} style={styles.fxShow} accessibilityRole="button">
            <Text style={styles.fxShowText}>Show me where</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
};

// --------------------------------------------------------------- What we checked

const Accordion: React.FC<{ title: string; summary: string; warn?: boolean; label?: string; initiallyOpen?: boolean; children: React.ReactNode }> = ({
  title,
  summary,
  warn,
  label = 'Show',
  initiallyOpen = false,
  children,
}) => {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <View>
      <Pressable onPress={() => setOpen((v) => !v)} style={styles.acr} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <View style={styles.flex1}>
          <Text style={styles.acrTitle}>{title}</Text>
          <Text style={[styles.acrSummary, warn && styles.acrWarn]}>{summary}</Text>
        </View>
        <View style={styles.acrRight}>
          {!open && !!label && <Text style={styles.acrLabel}>{label}</Text>}
          <View style={{ transform: [{ rotate: open ? '-90deg' : '90deg' }] }}>
            <LineIcon name="chevronRight" size={16} color={brand.primary} />
          </View>
        </View>
      </Pressable>
      {open && <View style={styles.acb}>{children}</View>}
    </View>
  );
};

const STATUS_COLOR = { ok: '#0F7A55', minor: '#1F5FBF', serious: brand.danger, none: brand.hint } as const;

const PairRows: React.FC<{ group: PairGroup }> = ({ group }) => (
  <>
    {group.pairs.map((row, i) => (
      <View key={i} style={styles.prw}>
        <Text style={styles.prwText}>
          {row.a} <Text style={styles.prwArrow}>→</Text> {row.b}
        </Text>
        <View style={styles.prwStatus}>
          {row.status.tone === 'ok' ? (
            <LineIcon name="check" size={12} color={STATUS_COLOR.ok} strokeWidth={3} />
          ) : row.status.tone !== 'none' ? (
            <View style={[styles.statusDot, { backgroundColor: STATUS_COLOR[row.status.tone] }]} />
          ) : null}
          <Text style={[styles.prwStatusText, { color: STATUS_COLOR[row.status.tone] }]}>{row.status.label}</Text>
        </View>
      </View>
    ))}
  </>
);

/** The paper's objective and every pair the report checked, grouped the way they were chosen. */
export const CheckedTab: React.FC<{ result?: BackendScanResult }> = ({ result }) => {
  const objective = result?.pairing?.general_objective;
  const { rows: objectives, summary: objectivesSummary, warn: objectivesWarn } = tracedObjectives(result);
  const { inOrder, objective: againstObjective, other } = checkedPairs(result);
  if (!objective && !objectives.length && !inOrder.pairs.length && !other.pairs.length) {
    return <Text style={styles.note}>This report was made before Resync listed the checks behind it. Scan again to see them.</Text>;
  }
  return (
    <>
      {!!objective && (
        <View style={styles.obj}>
          <Text style={styles.objKicker}>YOUR PAPER’S GENERAL OBJECTIVE</Text>
          <Text style={styles.objQuote}>“{objective.sentence}”</Text>
          <Text style={styles.objNote}>
            Found in {nameCase(objective.section)}. The Methodology, Results, Discussion and Conclusion are each checked against it (see “Checked against your objective”).
          </Text>
        </View>
      )}
      {objectives.length > 0 && (
        <Accordion
          title={`Objectives traced through your paper (${objectives.length})`}
          summary={objectivesSummary}
          warn={objectivesWarn}
          label=""
        >
          {objectives.map((o, i) => {
            const color = o.answered === null ? STATUS_COLOR.none : o.answered ? STATUS_COLOR.ok : STATUS_COLOR.minor;
            return (
              <View key={i} style={styles.prw}>
                <Text style={styles.prwText}>{o.text}</Text>
                <View style={styles.prwStatus}>
                  {o.answered ? <LineIcon name="check" size={12} color={color} strokeWidth={3} /> : o.answered === false ? <View style={[styles.statusDot, { backgroundColor: color }]} /> : null}
                  <Text style={[styles.prwStatusText, { color }]}>{o.where}</Text>
                </View>
              </View>
            );
          })}
        </Accordion>
      )}
      {inOrder.pairs.length > 0 && (
        <Accordion title="Part by part, in order" summary={groupSummary(inOrder)} warn={inOrder.problems > 0}>
          <Text style={styles.how}>
            <Text style={styles.howBold}>How these were checked: </Text>
            Your paper is read from its first part to its last. Each part is checked with the part right after it: does it lead into the next one, and does anything in the two disagree? Table labels and short statements (funding, consent) are not parts of the argument, so they are left out.
          </Text>
          <PairRows group={inOrder} />
        </Accordion>
      )}
      {againstObjective.pairs.length > 0 && (
        <Accordion title="Checked against your objective" summary={groupSummary(againstObjective)} warn={againstObjective.problems > 0}>
          <PairRows group={againstObjective} />
        </Accordion>
      )}
      {other.pairs.length > 0 && (
        <Accordion title="Other parts that must match" summary={groupSummary(other)} warn={other.problems > 0}>
          <PairRows group={other} />
        </Accordion>
      )}
    </>
  );
};

// --------------------------------------------------------------- An area's score

/** The popover body of an area scored with fixed costs: what its problems cost and the calculation. */
export const FixedCostSummary: React.FC<{ category: ScoreCategory; pct: number; onDetail: () => void }> = ({ category: c, pct, onDetail }) => {
  const summary = c.entry ? problemSummary(c.entry) : null;
  const formula = c.entry ? areaFormula(c.entry) : null;
  // The popover shows the bare sums ("100 − 30 − 5 = 65%"); the step-by-step view names each cost
  const [calc, result] = (formula ?? `= ${fmt(pct)}%`).replace(/\s*\([^)]*\)/g, '').split(/=\s*(?=[\d.]+%$)/);
  return (
    <>
      <Text style={styles.gt}>Starts at 100, minus lost points</Text>
      <View style={styles.b3}>
        <View style={{ width: `${pct}%`, backgroundColor: c.color }} />
      </View>
      {summary && (
        <Text style={styles.bs}>
          <Text style={styles.bsBold}>{summary.lead}</Text> {summary.rest}
        </Text>
      )}
      <Pressable onPress={onDetail} style={styles.cbx} accessibilityRole="button" accessibilityHint="Opens the step-by-step view">
        <Text style={styles.cbxHead}>How is this computed</Text>
        <Text style={styles.cbxLine}>
          {calc.trim()} = <Text style={styles.bsBold}>{result ?? `${fmt(pct)}%`}</Text>
        </Text>
        <Text style={styles.cbxLine}>Each problem costs a fixed amount, however long the paper is.</Text>
      </Pressable>
      <Text style={styles.stp} onPress={onDetail}>
        Tap the box for the step-by-step view.
      </Text>
    </>
  );
};

const KindRows: React.FC<{ title: string; rows: CheckRow[] }> = ({ title, rows }) => {
  const [open, setOpen] = useState(false);
  if (!rows.length) return null;
  const lost = lostTotal(rows);
  return (
    <>
      <Pressable onPress={() => setOpen((v) => !v)} style={styles.mac} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={styles.macTitle}>
          {title} <Text style={styles.macCount}>({rows.length})</Text>
        </Text>
        <View style={styles.acrRight}>
          <Text style={styles.macLost}>{lost > 0.005 ? `${fmt(lost)} points lost` : 'no problems'}</Text>
          <View style={{ transform: [{ rotate: open ? '-90deg' : '90deg' }] }}>
            <LineIcon name="chevronRight" size={15} color={brand.primary} />
          </View>
        </View>
      </Pressable>
      {open &&
        rows.map((row, i) => (
          <View key={i} style={styles.mrow}>
            <Text style={styles.mrowText}>{row.pair}</Text>
            <Text style={[styles.pillOk, row.lost > 0.005 && styles.pillLost]}>{row.lost > 0.005 ? `−${fmt(row.lost)}` : 'No problem'}</Text>
          </View>
        ))}
    </>
  );
};

type DetailProps = { category: ScoreCategory; pct: number; result?: BackendScanResult; visible: boolean; onClose: () => void };

/** An area's score step by step: the checks behind it, the costs, every problem that cost points, and each check by kind. */
export const FixedCostDetail: React.FC<DetailProps> = ({ category: c, pct, result, visible, onClose }) => {
  const entry = c.entry;
  if (!entry) return null;
  const basis = scoreBasis(entry, c.id, result?.manuscript_flow);
  const lost = lostPoints(result, c.id);
  const kinds = checksByKind(result, c.id);
  const total = (entry.flow?.items ?? 0) + (entry.cross?.items ?? 0);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.scrim} onPress={onClose}>
        <Pressable style={styles.mdl} onPress={() => {}}>
          <View style={styles.mh}>
            <View style={styles.flex1}>
              <View style={styles.mtt}>
                <View style={[styles.dot, { backgroundColor: c.color }]} />
                <Text style={styles.mttText}>
                  {c.name}: {fmt(pct)}%
                </Text>
              </View>
              <Text style={styles.mds}>
                <Text style={styles.bsBold}>What it checks </Text>
                {c.desc}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
              <Text style={styles.mcl}>Close</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.mbd}>
            <View style={styles.mput}>
              <Text style={styles.mputTitle}>Where this score comes from</Text>
              {basis.map((line, i) => (
                <View key={i} style={styles.mb}>
                  <Text style={styles.mbDot}>•</Text>
                  <Text style={styles.mbText}>
                    {line.count !== undefined && <Text style={styles.bsBold}>{line.count} </Text>}
                    {line.text}
                  </Text>
                </View>
              ))}
              <Text style={styles.mca}>
                The score starts at <Text style={styles.bsBold}>100</Text>. {costRule(c.id)}
              </Text>
              <Text style={styles.mfo}>{areaFormula(entry) ?? `${fmt(pct)}%`}</Text>
              <View style={styles.mbar}>
                <View style={{ width: `${pct}%`, backgroundColor: c.color }} />
              </View>
            </View>
            <Text style={styles.lh}>WHERE POINTS WERE LOST ({lost.length})</Text>
            {lost.length ? (
              lost.map((row, i) => (
                <View key={i} style={styles.lsr}>
                  <View style={styles.flex1}>
                    <Text style={styles.lsrPair}>{row.pair}</Text>
                    <Text style={styles.lsrWhy}>
                      {row.why}
                      {row.also ? `\n${row.also}` : ''}
                    </Text>
                  </View>
                  <Text style={styles.lsrPoints}>−{fmt(row.points)}</Text>
                </View>
              ))
            ) : (
              <Text style={styles.mca}>No points were lost.</Text>
            )}
            {total > 0 && (
              <Text style={styles.allChecks}>
                All {total} checks, by kind. Parts far apart that play the same roles (for example the abstract and each results part) count as one check, at the lowest result, so one problem is not counted many times.
              </Text>
            )}
            <KindRows title="Part by part, in order" rows={kinds.flow} />
            <KindRows title="Parts that must match" rows={kinds.cross} />
          </ScrollView>
        </Pressable>
      </Pressable>
      <NoticeHost modal />
    </Modal>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1, minWidth: 0 },
  note: { fontFamily: fonts.sans[400], fontSize: 13, lineHeight: 19, color: brand.sub },

  // To fix
  fx: { gap: 10, paddingTop: 16, paddingHorizontal: 16, paddingBottom: 14, borderRadius: 16, borderWidth: 1, borderColor: '#E0DEF5', backgroundColor: '#FFFFFF' },
  fxKicker: { fontFamily: fonts.sans[700], fontSize: 12, color: brand.muted },
  fxSeverity: { fontFamily: fonts.sans[700], color: '#2B7BD6' },
  fxTitle: { fontFamily: fonts.sans[800], fontSize: 18, lineHeight: 23, letterSpacing: -0.27, color: brand.ink },
  fxDesc: { fontFamily: fonts.sans[400], fontSize: 13.5, lineHeight: 21, color: brand.sub },
  fxFound: { fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 17, color: brand.label },
  fxFoundBold: { fontFamily: fonts.sans[600], color: brand.ink },
  fxStep: { gap: 10 },
  fxRule: { height: 1, marginVertical: 2, backgroundColor: '#ECEBF8' },
  fxStepLabel: { fontFamily: fonts.sans[700], fontSize: 12.5, color: brand.ink },
  fxOriginal: { fontFamily: 'serif', fontSize: 14, lineHeight: 21, color: brand.muted, textDecorationLine: 'line-through' },
  fxQuote: { paddingVertical: 13, paddingHorizontal: 14, borderRadius: 12, borderLeftWidth: 4, borderLeftColor: '#10B981', backgroundColor: '#ECFBF3' },
  fxQuoteText: { fontFamily: 'serif', fontSize: 15, lineHeight: 23, color: '#10311F' },
  fxWhere: { fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 17, color: brand.muted },
  fxShow: { alignSelf: 'flex-start', height: 36, paddingHorizontal: 16, borderRadius: 11, borderWidth: 1.5, borderColor: brand.border, backgroundColor: '#FFFFFF', justifyContent: 'center' },
  fxShowText: { fontFamily: fonts.sans[800], fontSize: 13, color: brand.primary },

  // What we checked
  obj: { padding: 16, borderRadius: 16, borderWidth: 1, borderColor: '#E0DEF5', backgroundColor: '#FFFFFF' },
  objKicker: { fontFamily: fonts.mono[500], fontSize: 10.5, letterSpacing: 1.05, color: brand.muted },
  objQuote: { marginVertical: 8, fontFamily: 'serif', fontSize: 15.5, lineHeight: 24, color: brand.ink },
  objNote: { fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 18, color: brand.muted },
  acr: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: '#E0DEF5', backgroundColor: '#FFFFFF' },
  acrTitle: { fontFamily: fonts.sans[800], fontSize: 14.5, lineHeight: 19, color: brand.ink },
  acrSummary: { marginTop: 3, fontFamily: fonts.sans[600], fontSize: 12, color: '#0F7A55' },
  acrWarn: { color: '#B45309' },
  acrRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  acrLabel: { fontFamily: fonts.sans[800], fontSize: 12.5, color: brand.primary },
  acb: { gap: 8, paddingTop: 8, paddingHorizontal: 2 },
  how: { paddingVertical: 12, paddingHorizontal: 14, borderRadius: 12, backgroundColor: '#F1F0FA', fontFamily: fonts.sans[400], fontSize: 12.5, lineHeight: 19, color: brand.label },
  howBold: { fontFamily: fonts.sans[700], color: brand.ink },
  prw: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: '#E0DEF5', backgroundColor: '#FFFFFF' },
  prwText: { flex: 1, minWidth: 0, fontFamily: fonts.sans[700], fontSize: 13, lineHeight: 17.5, color: brand.ink },
  prwArrow: { fontFamily: fonts.sans[500], color: '#8A88AA' },
  prwStatus: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  prwStatusText: { fontFamily: fonts.sans[800], fontSize: 12 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },

  // Popover body
  gt: { marginTop: 12, fontFamily: fonts.sans[800], fontSize: 13.5, color: '#1A0F4B' },
  b3: { flexDirection: 'row', height: 8, marginVertical: 6, borderRadius: 5, overflow: 'hidden', backgroundColor: '#EDECF2' },
  bs: { fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 17.5, color: brand.label },
  bsBold: { fontFamily: fonts.sans[800], color: '#1A0F4B' },
  cbx: { marginTop: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: '#EEEDF4', backgroundColor: '#F6F6FA' },
  cbxHead: { marginBottom: 4, fontFamily: fonts.sans[800], fontSize: 13, color: '#1A0F4B' },
  cbxLine: { fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 18.5, color: '#2A2750' },
  stp: { marginTop: 10, fontFamily: fonts.sans[700], fontSize: 12, color: '#6A0DC9' },

  // Step-by-step view
  scrim: { flex: 1, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 30, backgroundColor: 'rgba(11,10,46,0.5)' },
  mdl: { maxHeight: '100%', borderRadius: 18, overflow: 'hidden', backgroundColor: '#FFFFFF', elevation: 12 },
  mh: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingTop: 18, paddingHorizontal: 18, paddingBottom: 8 },
  mtt: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mttText: { fontFamily: fonts.sans[800], fontSize: 17, color: '#1A0F4B' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  mds: { marginTop: 4, fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 17, color: brand.muted },
  mcl: { fontFamily: fonts.sans[700], fontSize: 14, color: brand.muted },
  mbd: { paddingHorizontal: 18, paddingBottom: 18 },
  mput: { marginTop: 10, padding: 14, borderRadius: 12, backgroundColor: '#F6F6FA' },
  mputTitle: { marginBottom: 6, fontFamily: fonts.sans[800], fontSize: 13, color: '#1A0F4B' },
  mb: { flexDirection: 'row', gap: 8, marginBottom: 8, paddingLeft: 2 },
  mbDot: { fontFamily: fonts.sans[700], fontSize: 12.5, lineHeight: 19, color: '#2A2750' },
  mbText: { flex: 1, fontFamily: fonts.sans[400], fontSize: 12.5, lineHeight: 19, color: '#2A2750' },
  mca: { marginTop: 6, fontFamily: fonts.sans[600], fontSize: 12, lineHeight: 18, color: '#2A2750' },
  mfo: { marginTop: 8, fontFamily: fonts.sans[800], fontSize: 13, lineHeight: 19.5, color: '#1A0F4B' },
  mbar: { flexDirection: 'row', height: 9, marginTop: 12, borderRadius: 5, overflow: 'hidden', backgroundColor: '#E6E5EE' },
  lh: { marginTop: 16, fontFamily: fonts.mono[500], fontSize: 10.5, letterSpacing: 1.05, color: brand.muted },
  lsr: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#EEEDF6' },
  lsrPair: { fontFamily: fonts.sans[700], fontSize: 13, lineHeight: 17.5, color: brand.ink },
  lsrWhy: { marginTop: 3, fontFamily: fonts.sans[400], fontSize: 11.5, lineHeight: 16.5, color: brand.muted },
  lsrPoints: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, overflow: 'hidden', backgroundColor: '#FBF1D0', fontFamily: fonts.sans[800], fontSize: 12, color: '#B45309' },
  allChecks: { marginTop: 12, fontFamily: fonts.sans[500], fontSize: 12, lineHeight: 18, color: brand.muted },
  mac: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10, paddingVertical: 13, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: '#E0DEF5', backgroundColor: '#FFFFFF' },
  macTitle: { flexShrink: 1, fontFamily: fonts.sans[800], fontSize: 13.5, color: brand.ink },
  macCount: { fontFamily: fonts.sans[600], fontSize: 12, color: brand.muted },
  macLost: { fontFamily: fonts.sans[700], fontSize: 12, color: '#B45309' },
  mrow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: '#EEEDF6' },
  mrowText: { flex: 1, minWidth: 0, fontFamily: fonts.sans[600], fontSize: 12.5, color: brand.ink },
  pillOk: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, overflow: 'hidden', backgroundColor: '#DDF7E8', fontFamily: fonts.sans[800], fontSize: 11, color: '#0F7A55' },
  pillLost: { backgroundColor: '#FBF1D0', color: '#B45309' },
});
