// "What we checked" for a live report: a port of the website's PairAnalysisTab and CheckedSummary. The general objective, the
// objectives checklist, the two lists of pairs (next part, far-apart parts that must agree) and each pair's result, with the text
// that was read. Lists and pairs render only when opened, so a long paper (82 pairs) stays light.
import React, { memo, useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import { checkRows, pairVerdict, passageWhere, points, STATUS_LABELS, type Tone } from '../../data/traceability';
import { checkedCounts, groupTitle, roleGroupOf, sectionDisplayName } from '../../data/report';
import type { BackendScanResult, ComparedPassage, ManuscriptFlowPair, ObjectiveAim, ObjectiveTrace } from '../../data/scans';

type Sections = NonNullable<BackendScanResult['manuscript_sections']>;
type PassageHandler = (section: string, text: string, part: 'start' | 'end') => void;

/** The website's PLAIN map. The website (716e60b) has no entry for the newer "Missing link" verdicts, so a pair that lost points for a
 *  missing link reads "Fine" there; the phone gives them the website's own wording for that case instead. */
const PLAIN: Record<string, { text: string; icon: string; ink: string }> = {
  Critical: { text: 'Serious problem', icon: '✕', ink: '#E11D48' },
  Moderate: { text: 'Problem', icon: '!', ink: '#EA580C' },
  Minor: { text: 'Small problem', icon: '!', ink: '#0284C7' },
  'Loose link (Minor)': { text: 'Needs a linking sentence', icon: '!', ink: '#0284C7' },
  'Missing link': { text: 'Needs a linking sentence', icon: '!', ink: '#0284C7' },
  'Missing link (tip)': { text: 'Needs a linking sentence', icon: '!', ink: '#0284C7' },
  'Not AI-reviewed': { text: 'Not fully checked', icon: '?', ink: brand.muted },
  'Not rated': { text: 'Too short to check', icon: '–', ink: brand.hint },
  'No issue found': { text: 'Fine', icon: '✓', ink: brand.success },
};

/** The status words shown for a pair verdict label. */
export const statusText = (label: string) => (PLAIN[label] ?? PLAIN['No issue found']).text;

const BASIS = {
  next: 'Each part and the part right after it. The AI read both in full and checked that the first leads into the next, and that nothing in them disagrees. A part with very little text (for example a heading, one line and a table) is not asked for a linking sentence.',
  far: 'Parts far apart that must say the same thing, such as the objectives and the conclusion, or the results and the discussion. The AI read both in full and looked for goals, methods, numbers or claims that disagree.',
};

const ORDER: Tone[] = ['red', 'orange', 'blue', 'grey', 'green', 'indigo'];
const worstVerdict = (pairs: ManuscriptFlowPair[]) => pairs.map(pairVerdict).sort((a, b) => ORDER.indexOf(a.tone) - ORDER.indexOf(b.tone))[0];

const Status: React.FC<{ verdict: { label: string } }> = ({ verdict }) => {
  const plain = PLAIN[verdict.label] ?? PLAIN['No issue found'];
  return (
    <View style={styles.status}>
      <Text style={[styles.statusIcon, { color: plain.ink }]}>{plain.icon}</Text>
      <Text style={[styles.statusText, { color: plain.ink }]}>{plain.text}</Text>
    </View>
  );
};

/** The chevron used by every expandable row; the glyph turns when open. */
const Chevron: React.FC<{ open: boolean }> = ({ open }) => (
  <Text style={[styles.chevron, open && styles.chevronOpen]}>›</Text>
);

const PassageView: React.FC<{ passage: ComparedPassage; label: string; onShow?: () => void }> = ({ passage, label, onShow }) => (
  <View style={styles.passage}>
    <View style={styles.passageHead}>
      <Text style={styles.passageLabel} numberOfLines={3}>{`${label}: ${passageWhere(passage)}`}</Text>
      {onShow ? (
        <Pressable accessibilityRole="button" onPress={onShow} hitSlop={8}>
          <Text style={styles.showWhere}>Show me where</Text>
        </Pressable>
      ) : null}
    </View>
    {passage.text ? <Text style={styles.passageText}>{passage.text}</Text> : <Text style={styles.note}>The compared text is in the full report.</Text>}
  </View>
);

const PointsTable: React.FC<{ pair: ManuscriptFlowPair }> = ({ pair }) => (
  <View style={styles.table}>
    <View style={[styles.tableRow, styles.tableHead]}>
      <Text style={[styles.tableCell, styles.tableHeadText, styles.colCategory]}>Category</Text>
      <Text style={[styles.tableCell, styles.tableHeadText, styles.colRule]}>Rule</Text>
      <Text style={[styles.tableCell, styles.tableHeadText, styles.colPoints]}>Points</Text>
    </View>
    {checkRows(pair).map((row) => {
      const lowered = row.check?.counted && (row.check.credit ?? 1) < 1;
      return (
        <View key={row.name} style={styles.tableRow}>
          <Text style={[styles.tableCell, styles.bold, styles.colCategory]}>{row.label}</Text>
          <View style={[styles.tableCell, styles.colRule]}>
            <Text style={styles.tableText}>{row.rule}</Text>
            {row.check && !row.check.counted ? <Text style={styles.tableNote}>{row.note || STATUS_LABELS[row.check.status]}</Text>
              : row.check?.counted && row.note ? <Text style={styles.tableNote}>{row.note}</Text> : null}
          </View>
          <Text style={[styles.tableCell, styles.colPoints, styles.tableNumber, lowered && styles.lowered]}>
            {row.check?.counted ? `${points(row.check.credit)} / 1` : '—'}
          </Text>
        </View>
      );
    })}
  </View>
);

/** A pair's details, built only when the pair is opened. */
const PairDetails: React.FC<{ pair: ManuscriptFlowPair; onShowPassage?: PassageHandler }> = ({ pair, onShowPassage }) => {
  const [showPoints, setShowPoints] = useState(false);
  const lost = pair.score_trace?.points_lost ?? 0;
  const finding = pair.explanation?.highlighted_inconsistencies?.[0];
  const passages = pair.compared_passages;
  const rule = pair.explanation?.severity_rule;
  return (
    <View style={styles.details}>
      {pair.relationship_checked ? <Text style={styles.body}><Text style={styles.bold}>What we checked: </Text>{pair.relationship_checked}</Text> : null}
      {lost > 0 ? <Text style={styles.cost}>{`This cost your score ${points(lost)} ${lost === 1 ? 'point' : 'points'}.`}</Text> : null}
      {finding ? (
        <View style={styles.finding}>
          <Text style={styles.findingWhat}>{finding.what}</Text>
          <Text style={styles.findingWhy}>{finding.why}</Text>
          {rule ? <Text style={styles.ruleText}><Text style={styles.bold}>{`Why ${pair.severity}: `}</Text>{rule.replace(/^\w+:\s*/, '')}</Text> : null}
        </View>
      ) : null}
      {passages ? (
        <View style={styles.passages}>
          <Text style={styles.sectionLabel}>The text we read</Text>
          {(['section_a', 'section_b'] as const).map((side) => {
            const passage = passages[side];
            return (
              <PassageView
                key={side}
                passage={passage}
                label={side === 'section_a' ? 'First' : 'Second'}
                onShow={onShowPassage && passage.text ? () => onShowPassage(passage.section, passage.text!, passage.part) : undefined}
              />
            );
          })}
        </View>
      ) : null}
      {pair.score_trace ? (
        <View>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: showPoints }} onPress={() => setShowPoints((v) => !v)} style={styles.pointsToggle}>
            <Text style={styles.pointsToggleText}>{showPoints ? 'Hide the points in each area' : 'Show the points in each area'}</Text>
          </Pressable>
          {showPoints ? <PointsTable pair={pair} /> : null}
        </View>
      ) : null}
    </View>
  );
};

interface PairRowProps {
  pair: ManuscriptFlowPair;
  sections: Sections;
  open: boolean;
  onToggle: (order: number) => void;
  onShowPassage?: PassageHandler;
}

/** One pair: its name and result; its details only when open. Memoised so a tap re-renders only the row it changes. */
const PairRow = memo(function PairRow({ pair, sections, open, onToggle, onShowPassage }: PairRowProps) {
  const name = (value: string) => sectionDisplayName(value, sections);
  const arrow = pair.adjacent === false ? '↔' : '→';
  return (
    <View style={[styles.pair, open && styles.pairOpen]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => onToggle(pair.order)} style={styles.pairHead}>
        <Text style={styles.pairName}>{`${name(pair.section_a)} ${arrow} ${name(pair.section_b)}`}</Text>
        <Status verdict={pairVerdict(pair)} />
        <Chevron open={open} />
      </Pressable>
      {open ? <PairDetails pair={pair} onShowPassage={onShowPassage} /> : null}
    </View>
  );
});

const CheckedList: React.FC<{
  kind: keyof typeof BASIS;
  title: string;
  counts: ReturnType<typeof checkedCounts>['next'];
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}> = ({ kind, title, counts, open, onToggle, children }) => {
  const found = [
    counts.problems ? `${counts.problems} with a problem` : '',
    counts.links ? `${counts.links} ${counts.links === 1 ? 'needs' : 'need'} a linking sentence` : '',
  ].filter(Boolean).join(', ');
  const checked = `${counts.total} ${counts.total === 1 ? 'pair' : 'pairs'} checked${counts.reviewed === counts.total ? '' : ` (${counts.reviewed} reviewed by the AI)`}`;
  return (
    <View style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onToggle} style={styles.listHead}>
        <View style={styles.listHeadText}>
          <Text style={styles.listTitle}>{title}</Text>
          <Text style={styles.listCount}>
            {checked} · <Text style={found ? styles.warn : styles.ok}>{found || 'no problems found'}</Text>
          </Text>
        </View>
        <Text style={styles.showHide}>{open ? 'Hide' : 'Show'}</Text>
        <Chevron open={open} />
      </Pressable>
      {open ? (
        <View style={styles.listBody}>
          <View style={styles.basis}>
            <Text style={styles.body}><Text style={styles.bold}>How these were checked: </Text>{BASIS[kind]}</Text>
          </View>
          {children}
        </View>
      ) : null}
    </View>
  );
};

const ObjectiveTraceBox: React.FC<{ trace?: ObjectiveTrace; sections: Sections }> = ({ trace, sections }) => {
  const [open, setOpen] = useState(false);
  const aims = trace?.aims ?? [];
  if (!aims.length) { return null; }
  const missing = aims.filter((aim) => aim.answered === false).length;
  const label = (aim: ObjectiveAim) => aim.kind === 'general' ? 'General objective' : aim.kind === 'abstract' ? 'Aim in the abstract' : `Objective ${aim.number}`;
  const mark = (value: boolean | null) => value == null ? <Text style={styles.markNone} accessibilityLabel="This part was not found in your paper">–</Text>
    : value ? <Text style={styles.markYes} accessibilityLabel="Found">✓</Text> : <Text style={styles.markNo} accessibilityLabel="Not found">✗</Text>;
  return (
    <View style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((v) => !v)} style={styles.listHead}>
        <View style={styles.listHeadText}>
          <Text style={styles.listTitle}>{`Objectives traced through your paper (${aims.length})`}</Text>
          <Text style={missing ? styles.warn : styles.ok}>
            {missing ? `${missing} ${missing === 1 ? 'objective is' : 'objectives are'} never answered` : 'Every objective is answered in the Results or the Conclusion'}
          </Text>
        </View>
        <Chevron open={open} />
      </Pressable>
      {open ? (
        <View style={styles.listBody}>
          <Text style={styles.note}>
            {'Each objective\'s key words are looked for in the Methodology, the Results and Discussion, and the Conclusion. An objective found in neither the Results nor the Conclusion is listed in "To fix".'}
          </Text>
          {aims.map((aim, index) => (
            <View key={index} style={[styles.aim, aim.answered === false && styles.aimMissing]}>
              <Text style={styles.aimText}>
                <Text style={styles.bold}>{label(aim)} </Text>
                <Text style={styles.body}>{aim.text.length > 90 ? `${aim.text.slice(0, 90)}…` : aim.text}</Text>
              </Text>
              <Text style={styles.aimWhere}>{`in ${sectionDisplayName(aim.section, sections)}`}</Text>
              <View style={styles.marks}>
                <Text style={styles.markLabel}>Methods {mark(aim.found.methods)}</Text>
                <Text style={styles.markLabel}>Results {mark(aim.found.results)}</Text>
                <Text style={styles.markLabel}>Conclusion {mark(aim.found.conclusion)}</Text>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
};

export const CheckedTab: React.FC<{ result: BackendScanResult; onShowPassage?: PassageHandler }> = ({ result, onShowPassage }) => {
  const sections = useMemo<Sections>(() => result.manuscript_sections ?? [], [result.manuscript_sections]);
  const flow = useMemo(() => result.manuscript_flow ?? [], [result.manuscript_flow]);
  const counts = useMemo(() => checkedCounts(flow), [flow]);
  const byPosition = (a: ManuscriptFlowPair, b: ManuscriptFlowPair) => (a.index_a ?? a.order) - (b.index_a ?? b.order) || (a.index_b ?? 0) - (b.index_b ?? 0);
  const neighbours = useMemo(() => flow.filter((pair) => pair.adjacent !== false).sort(byPosition), [flow]);
  const cross = useMemo(() => flow.filter((pair) => pair.adjacent === false).sort(byPosition), [flow]);
  const groups = useMemo(() => {
    const map = new Map<string, ManuscriptFlowPair[]>();
    for (const pair of cross) {
      const name = roleGroupOf(pair);
      map.set(name, [...(map.get(name) ?? []), pair]);
    }
    return [...map.entries()];
  }, [cross]);

  const [openOrder, setOpenOrder] = useState<number | null>(null);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [openList, setOpenList] = useState<'next' | 'far' | null>(null);
  // Both lists start closed; opening one closes the other.
  const toggleList = (kind: 'next' | 'far') => setOpenList((current) => (current === kind ? null : kind));
  const toggleOrder = useCallback((order: number) => setOpenOrder((current) => (current === order ? null : order)), []);

  const card = (pair: ManuscriptFlowPair) => (
    <PairRow key={pair.order} pair={pair} sections={sections} open={openOrder === pair.order} onToggle={toggleOrder} onShowPassage={onShowPassage} />
  );
  const objective = result.pairing?.general_objective;

  return (
    <View style={styles.root}>
      {objective?.sentence ? (
        <View style={styles.card}>
          <View style={styles.objectiveBox}>
            <Text style={styles.sectionLabel}>Your paper's general objective</Text>
            <Text style={styles.objectiveSentence}>{`“${objective.sentence}”`}</Text>
            <Text style={styles.note}>
              {`Found in ${sectionDisplayName(objective.section, sections)}. Every part is checked against it, and the parts that must agree include this part compared with the methods, results, discussion, conclusion and abstract.`}
            </Text>
          </View>
        </View>
      ) : null}

      <ObjectiveTraceBox trace={result.pairing?.objective_trace} sections={sections} />

      <CheckedList kind="next" title="Part to next part" counts={counts.next} open={openList === 'next'} onToggle={() => toggleList('next')}>
        <View style={styles.pairs}>{neighbours.map(card)}</View>
      </CheckedList>

      {!cross.length ? <Text style={styles.note}>Your paper has no far-apart parts that must agree.</Text> : null}
      {cross.length > 0 ? (
        <CheckedList kind="far" title="Parts that must agree" counts={counts.far} open={openList === 'far'} onToggle={() => toggleList('far')}>
          <View style={styles.pairs}>
            {groups.map(([name, pairs]) => {
              if (pairs.length === 1) { return card(pairs[0]); }
              const open = openGroup === name;
              const verdict = worstVerdict(pairs);
              return (
                <View key={name} style={[styles.pair, open && styles.pairOpen]}>
                  <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpenGroup(open ? null : name)} style={styles.pairHead}>
                    <Text style={styles.pairName}>{`${groupTitle(name)} (${pairs.length} parts)`}</Text>
                    <Status verdict={verdict} />
                    <Chevron open={open} />
                  </Pressable>
                  {open ? <View style={styles.groupBody}>{pairs.map(card)}</View> : null}
                </View>
              );
            })}
          </View>
        </CheckedList>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  root: { gap: 10 },
  card: { borderRadius: 16, borderWidth: 1, borderColor: brand.line, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  objectiveBox: { padding: 14, gap: 6 },
  objectiveSentence: { fontFamily: fonts.sans[500], fontSize: 13.5, lineHeight: 20, color: brand.ink },
  sectionLabel: { fontFamily: fonts.sans[700], fontSize: 11, letterSpacing: 0.6, color: brand.hint, textTransform: 'uppercase' },
  note: { fontFamily: fonts.sans[400], fontSize: 12.5, lineHeight: 18, color: brand.muted },
  body: { fontFamily: fonts.sans[400], fontSize: 13, lineHeight: 19, color: brand.label },
  bold: { fontFamily: fonts.sans[700], color: brand.ink },
  warn: { fontFamily: fonts.sans[600], fontSize: 12, color: '#B45309' },
  ok: { fontFamily: fonts.sans[600], fontSize: 12, color: brand.success },

  listHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  listHeadText: { flex: 1, gap: 2 },
  listTitle: { fontFamily: fonts.sans[800], fontSize: 14, color: brand.ink },
  listCount: { fontFamily: fonts.sans[400], fontSize: 12, color: brand.sub },
  showHide: { fontFamily: fonts.sans[700], fontSize: 11.5, color: brand.primary },
  listBody: { gap: 8, padding: 10, borderTopWidth: 1, borderTopColor: brand.softLine },
  basis: { borderRadius: 12, backgroundColor: brand.soft, paddingHorizontal: 12, paddingVertical: 10 },

  chevron: { fontFamily: fonts.sans[700], fontSize: 20, lineHeight: 20, color: brand.icon, width: 12, textAlign: 'center' },
  chevronOpen: { transform: [{ rotate: '90deg' }] },

  pairs: { gap: 8 },
  pair: { borderRadius: 14, borderWidth: 1, borderColor: brand.border, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  pairOpen: { borderColor: '#B9B6F2' },
  pairHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  pairName: { flex: 1, fontFamily: fonts.sans[600], fontSize: 13, lineHeight: 18, color: brand.ink },
  groupBody: { gap: 6, padding: 8, borderTopWidth: 1, borderTopColor: brand.softLine },

  status: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 },
  statusIcon: { fontFamily: fonts.sans[700], fontSize: 12 },
  statusText: { fontFamily: fonts.sans[700], fontSize: 12 },

  details: { gap: 10, borderTopWidth: 1, borderTopColor: brand.softLine, paddingHorizontal: 12, paddingBottom: 12, paddingTop: 10 },
  cost: { fontFamily: fonts.sans[500], fontSize: 12, color: '#BE123C' },
  finding: { gap: 4, borderRadius: 12, borderWidth: 1, borderColor: '#FECDD3', backgroundColor: '#FFF1F2', padding: 10 },
  findingWhat: { fontFamily: fonts.sans[700], fontSize: 13, color: brand.ink },
  findingWhy: { fontFamily: fonts.sans[400], fontSize: 12.5, lineHeight: 18, color: brand.label },
  ruleText: { fontFamily: fonts.sans[400], fontSize: 11.5, lineHeight: 17, color: brand.muted },
  passages: { gap: 8 },
  passage: { gap: 6, borderRadius: 12, backgroundColor: brand.soft, padding: 10 },
  passageHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  passageLabel: { flex: 1, fontFamily: fonts.sans[700], fontSize: 11, color: brand.hint },
  passageText: { fontFamily: fonts.sans[400], fontSize: 12.5, lineHeight: 19, color: brand.label },
  showWhere: { fontFamily: fonts.sans[700], fontSize: 11.5, color: brand.primary },

  pointsToggle: { borderRadius: 12, backgroundColor: brand.soft, paddingHorizontal: 12, paddingVertical: 9 },
  pointsToggleText: { fontFamily: fonts.sans[700], fontSize: 12, color: brand.primary },
  table: { marginTop: 8, borderRadius: 12, backgroundColor: brand.soft, paddingHorizontal: 10, paddingVertical: 4 },
  tableRow: { flexDirection: 'row', alignItems: 'flex-start', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: brand.line, paddingVertical: 6 },
  tableHead: { borderTopWidth: 0 },
  tableCell: { paddingRight: 6 },
  tableHeadText: { fontFamily: fonts.sans[700], fontSize: 10.5, color: brand.hint, textTransform: 'uppercase' },
  tableText: { fontFamily: fonts.sans[400], fontSize: 12, lineHeight: 17, color: brand.label },
  tableNote: { fontFamily: fonts.sans[400], fontSize: 11, lineHeight: 15, color: brand.muted },
  tableNumber: { fontFamily: fonts.sans[700], fontSize: 12, color: brand.ink, textAlign: 'right' },
  lowered: { color: '#BE123C' },
  colCategory: { flex: 1.1 },
  colRule: { flex: 1.6 },
  colPoints: { flex: 0.8, textAlign: 'right' },

  aim: { gap: 3, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: brand.line, paddingVertical: 8, paddingHorizontal: 4 },
  aimMissing: { backgroundColor: '#FFF1F2', borderRadius: 8 },
  aimText: { fontSize: 12.5, lineHeight: 18 },
  aimWhere: { fontFamily: fonts.sans[400], fontSize: 11, color: brand.hint },
  marks: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 2 },
  markLabel: { fontFamily: fonts.sans[500], fontSize: 11.5, color: brand.muted },
  markYes: { fontFamily: fonts.sans[700], color: brand.success },
  markNo: { fontFamily: fonts.sans[700], color: '#E11D48' },
  markNone: { fontFamily: fonts.sans[700], color: brand.hint },
});
