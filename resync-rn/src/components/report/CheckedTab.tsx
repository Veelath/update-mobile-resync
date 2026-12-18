// "What we checked" for a live report: a port of the website's PairAnalysisTab and CheckedSummary. Two lists in the website's order:
// Neighbor Pairs, then Cross-Section Pairs (the far-apart pairs, the objective ones first, grouped by the roles they are scored in). Also the general objective, the objectives checklist, and
// each pair's result with the text that was read. Lists and pairs render only when opened, so a long paper (82 pairs) stays light.
import React, { memo, useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { pairingSummary } from '../../data/reportPairings';
import { pairLabel, problemNote } from '../../lib/pairLabel';

const asRow = (p: { a: string; b: string; within?: string }) => ({ section_a: p.a, section_b: p.b, within: p.within });
import { hasNoScore, pairVerdict, passageWhere, type Tone } from '../../data/traceability';
import { inScore, ledgerOf } from '../../data/ledger';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import { groupTitle, roleGroupOf, sectionDisplayName } from '../../data/report';
import { CoverageList } from './CoverageList';
import type { BackendScanResult, ComparedPassage, LedgerRow, ManuscriptFlowPair, ObjectiveAim, ObjectiveTrace } from '../../data/scans';

type Sections = NonNullable<BackendScanResult['manuscript_sections']>;
type PassageHandler = (section: string, text: string, part: 'start' | 'end') => void;
type ListKind = 'next' | 'far';

/** The website's PLAIN map (a409bf5). Every link verdict has its own entry, so a pair that lost points for a missing or weak link
 *  never reads "Fine"; a label the map does not know falls back to "Fine", as on the website. */
const PLAIN: Record<string, { text: string; icon: string; ink: string }> = {
  Critical: { text: 'Serious problem', icon: '✕', ink: '#E11D48' },
  Moderate: { text: 'Problem', icon: '!', ink: '#EA580C' },
  Minor: { text: 'Small problem', icon: '●', ink: '#0284C7' },
  'Missing link': { text: 'Needs a linking sentence', icon: '↔', ink: '#0284C7' },
  'Weak link': { text: 'Weakly connected: needs a linking sentence', icon: '↔', ink: '#0284C7' },
  'Missing link (tip)': { text: 'Needs a linking sentence', icon: '↔', ink: '#0284C7' },
  'Loose link (Minor)': { text: 'Needs a linking sentence', icon: '↔', ink: '#0284C7' },
  'Not AI-reviewed': { text: 'Not fully checked', icon: '?', ink: brand.muted },
  'Not rated': { text: 'Too short to check', icon: '–', ink: brand.hint },
  'No issue found': { text: 'Fine', icon: '✓', ink: brand.success },
};

/** The status words shown for a pair verdict label. */
export const statusText = (label: string) => (PLAIN[label] ?? PLAIN['No issue found']).text;

const BASIS = {
  next: 'Your paper is read from its first part to its last. Each part is checked with the part right after it: does it lead into the next one, and does anything in the two disagree? Table labels and short statements (funding, consent) are not parts of the argument, so they are left out.',
  far: 'Parts that are far apart but must say the same thing. Your objective or purpose comes first: does the Methodology plan for it, do the Results report on it, do the Discussion and the Conclusion answer it? Then the others, such as the Methods and the Results, or the Abstract and the rest of the paper. The AI read both parts in full and looked for aims, methods, numbers or claims that disagree.',
};

const ORDER: Tone[] = ['red', 'orange', 'blue', 'grey', 'green', 'indigo'];
const worstVerdict = (pairs: ManuscriptFlowPair[], rowOf: (pair: ManuscriptFlowPair) => LedgerRow | undefined) => pairs.map((pair) => pairVerdict(pair, rowOf(pair))).sort((a, b) => ORDER.indexOf(a.tone) - ORDER.indexOf(b.tone))[0];

/** A far-apart pair that checks a part against the paper's objective (one of its two parts holds the objectives). */
const isObjectivePair = (pair: ManuscriptFlowPair) => pair.adjacent === false && (pair.roles?.section_a === 'objectives' || pair.roles?.section_b === 'objectives');

interface ListCounts { total: number; reviewed: number; problems: number }

/** The counts line of each list, as the website's checkedCounts: the far-apart pairs are one list, objective pairs included. */
function listCounts(flow: ManuscriptFlowPair[], ledger: LedgerRow[] | null) {
  const rated = flow.filter((pair) => pair.scores?.overall_coherence != null);
  // One Overall Score: a pair is a problem only when the score counts its finding (a duplicate or held finding is not)
  const problem = (pair: ManuscriptFlowPair) => ledger ? inScore(ledger, pair.order) : pair.severity === 'Critical' || pair.severity === 'Moderate' || pair.severity === 'Minor';
  const reviewed = (pair: ManuscriptFlowPair) => pair.ai_review?.reviewed ?? pair.explanation != null;
  const of = (pairs: ManuscriptFlowPair[]): ListCounts => ({
    total: pairs.length,
    reviewed: pairs.filter(reviewed).length,
    problems: pairs.filter(problem).length,
  });
  return {
    next: of(rated.filter((pair) => pair.adjacent !== false)),
    far: of(rated.filter((pair) => pair.adjacent === false)),
  };
}

// Neighbor Pairs run in the order of the paper: the first part first, then the part it is paired with.
const byPosition = (a: ManuscriptFlowPair, b: ManuscriptFlowPair) => (a.index_a ?? a.order) - (b.index_a ?? b.order) || (a.index_b ?? 0) - (b.index_b ?? 0);

// Cross-Section Pairs run the most important first (the website's compareFarPairs): the pairs with the objective, in the order it is
// answered (Methodology, Results, Discussion, Conclusion), then the pairs whose two parts must agree, then every other pair; each group in paper order.
const ANSWERED_IN = ['abstract', 'introduction', 'objectives', 'literature', 'methodology', 'results', 'discussion', 'conclusion'];
/** The 14 pairs of parts that must agree (docs/PAIRING.md), as sorted role names. */
const FIXED_ROLE_PAIRS = new Set(['methodology|objectives', 'objectives|results', 'discussion|objectives', 'conclusion|objectives', 'methodology|results',
  'discussion|methodology', 'conclusion|methodology', 'conclusion|introduction', 'abstract|results', 'abstract|conclusion', 'abstract|methodology',
  'abstract|objectives', 'conclusion|results', 'conclusion|discussion']);
const importance = (pair: ManuscriptFlowPair): [number, number] => {
  const a = pair.roles?.section_a, b = pair.roles?.section_b;
  if (isObjectivePair(pair)) {
    const other = a === 'objectives' ? b : a;
    const at = ANSWERED_IN.indexOf(other ?? '');
    return [0, at < 0 ? ANSWERED_IN.length : at];
  }
  return [a && b && FIXED_ROLE_PAIRS.has([a, b].sort().join('|')) ? 1 : 2, 0];
};
export const compareFarPairs = (a: ManuscriptFlowPair, b: ManuscriptFlowPair) => {
  const [tierA, atA] = importance(a), [tierB, atB] = importance(b);
  return tierA - tierB || atA - atB || (a.index_a ?? a.order) - (b.index_a ?? b.order) || (a.index_b ?? 0) - (b.index_b ?? 0);
};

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

/** A pair's details, built only when the pair is opened. */
const PairDetails: React.FC<{ pair: ManuscriptFlowPair; onShowPassage?: PassageHandler }> = ({ pair, onShowPassage }) => {
  const finding = pair.explanation?.highlighted_inconsistencies?.[0];
  const passages = pair.compared_passages;
  const rule = pair.explanation?.severity_rule;
  return (
    <View style={styles.details}>
      {pair.relationship_checked ? <Text style={styles.body}><Text style={styles.bold}>What was checked: </Text>{pair.relationship_checked}</Text> : null}
      {finding ? (
        <View style={styles.finding}>
          <Text style={styles.findingWhat}>{finding.what}</Text>
          <Text style={styles.findingWhy}>{finding.why}</Text>
          {rule ? <Text style={styles.ruleText}><Text style={styles.bold}>{`Why ${pair.severity}: `}</Text>{rule.replace(/^\w+:\s*/, '').replace(/\s*Costs its area \d+ points\.?/, '')}</Text> : null}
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
    </View>
  );
};

interface PairRowProps {
  pair: ManuscriptFlowPair;
  /** The pair's ledger row, when the report has one: it decides the verdict. */
  row?: LedgerRow;
  sections: Sections;
  open: boolean;
  onToggle: (order: number) => void;
  onShowPassage?: PassageHandler;
}

/** One pair: its name and result; its details only when open. Memoised so a tap re-renders only the row it changes. */
const PairRow = memo(function PairRow({ pair, row, sections, open, onToggle, onShowPassage }: PairRowProps) {
  const name = (value: string) => sectionDisplayName(value, sections);
  const arrow = pair.adjacent === false ? '↔' : '→';
  return (
    <View style={[styles.pair, open && styles.pairOpen]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => onToggle(pair.order)} style={styles.pairHead}>
        <Text style={styles.pairName}>{`${name(pair.section_a)} ${arrow} ${name(pair.section_b)}`}</Text>
        <Status verdict={pairVerdict(pair, row)} />
        <Chevron open={open} />
      </Pressable>
      {open ? <PairDetails pair={pair} onShowPassage={onShowPassage} /> : null}
    </View>
  );
});

const CheckedList: React.FC<{
  kind: keyof typeof BASIS;
  title: string;
  counts: ListCounts;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}> = ({ kind, title, counts, open, onToggle, children }) => {
  const found = counts.problems ? `${counts.problems} with a problem` : '';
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

/** The picture at the top of "Pairings" (design "5 · Report", the website's PairingsSummary): the score as blocks, the pairs that
 *  do not match, the pairs that line up, and what could not be checked. Every number comes from the scan's own pairs. */
const PairingsSummary: React.FC<{ result: BackendScanResult }> = ({ result }) => {
  const [allAligned, setAllAligned] = useState(false);
  const summary = useMemo(() => pairingSummary(result), [result]);
  const breakdown = result.dimension_breakdown ?? result.score_breakdown?.dimension_breakdown ?? undefined;
  const noScore = hasNoScore(result, breakdown);
  const overall = Math.round(result.overall_coherence_score);
  const problems = summary.problems;
  const shownAligned = allAligned ? summary.aligned : summary.aligned.slice(0, 4);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return (
    <View style={styles.summary}>
      <View style={styles.card}>
        <View style={styles.summaryPad}>
          <Text style={[styles.sumLabel, { color: brand.sub }]}>HOW YOUR SCORE WAS MADE</Text>
          <View style={styles.blocks}>
            <Text style={[styles.block, styles.blockIndigo]}>100</Text>
            {problems.map((p) => (
              <React.Fragment key={p.order}>
                <Text style={styles.minus}>−</Text>
                <Text style={[styles.block, styles.blockRose]}>{String(p.points)}</Text>
              </React.Fragment>
            ))}
            <Text style={styles.minus}>=</Text>
            <Text style={[styles.block, styles.blockSolid]}>{noScore ? '–' : String(overall)}</Text>
          </View>
          <Text style={styles.note}>{`${plural(summary.checked, 'pair', 'pairs')} checked · ${summary.problems.length} don’t match`}</Text>
        </View>
      </View>

      {problems.length > 0 ? (
        <View style={styles.card}>
          <View style={styles.summaryPad}>
            <Text style={[styles.sumLabel, { color: '#E11D48' }]}>SHOULD AGREE, BUT DON’T</Text>
            {problems.map((p) => (
              <View key={p.order} style={styles.problemRow}>
                <Text style={styles.problemPoints}>{p.points > 0 ? `−${p.points}` : 'under 1'}</Text>
                <View style={styles.problemText}>
                  <Text style={styles.pairName}>{pairLabel(asRow(p))}</Text>
                  <Text style={styles.note}>{problemNote(p)}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {summary.aligned.length > 0 ? (
        <View style={styles.card}>
          <View style={styles.summaryPad}>
            <Text style={[styles.sumLabel, { color: brand.success }]}>{`LINE UP NICELY · ${summary.aligned.length}`}</Text>
            {shownAligned.map((p) => (
              <Text key={p.order} style={styles.okLine}>{`✓ ${pairLabel(asRow(p))}`}</Text>
            ))}
            {summary.aligned.length > 4 ? (
              <Pressable accessibilityRole="button" onPress={() => setAllAligned((v) => !v)} hitSlop={6}>
                <Text style={styles.moreLink}>{allAligned ? 'Show fewer' : `+${summary.aligned.length - 4} more`}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      {summary.unchecked > 0 ? <Text style={styles.warnNote}>{`${plural(summary.unchecked, 'pair', 'pairs')} could not be checked.`}</Text> : null}
      {summary.noAbstract ? <Text style={styles.warnNote}>No Abstract found, so its pairs weren’t checked.</Text> : null}
    </View>
  );
};

export const CheckedTab: React.FC<{ result: BackendScanResult; onShowPassage?: PassageHandler }> = ({ result, onShowPassage }) => {
  const sections = useMemo<Sections>(() => result.manuscript_sections ?? [], [result.manuscript_sections]);
  const flow = useMemo(() => result.manuscript_flow ?? [], [result.manuscript_flow]);
  const ledger = useMemo(() => ledgerOf(result), [result]);
  const rowOf = useCallback((pair: ManuscriptFlowPair) => ledger?.find((row) => row.order === pair.order), [ledger]);
  const counts = useMemo(() => listCounts(flow, ledger), [flow, ledger]);
  const neighbours = useMemo(() => flow.filter((pair) => pair.adjacent !== false).sort(byPosition), [flow]);
  const cross = useMemo(() => flow.filter((pair) => pair.adjacent === false).sort(compareFarPairs), [flow]);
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
  // The lists start closed, so the tab is short; opening one closes the others.
  const [openList, setOpenList] = useState<ListKind | null>(null);
  const toggleList = (kind: ListKind) => setOpenList((current) => (current === kind ? null : kind));
  const toggleOrder = useCallback((order: number) => setOpenOrder((current) => (current === order ? null : order)), []);

  const card = (pair: ManuscriptFlowPair) => (
    <PairRow key={pair.order} pair={pair} row={rowOf(pair)} sections={sections} open={openOrder === pair.order} onToggle={toggleOrder} onShowPassage={onShowPassage} />
  );
  const objective = result.pairing?.general_objective;

  return (
    <View style={styles.root}>
      <PairingsSummary result={result} />

      {objective?.sentence ? (
        <View style={styles.card}>
          <View style={styles.objectiveBox}>
            <Text style={styles.sectionLabel}>Your paper's general objective</Text>
            <Text style={styles.objectiveSentence}>{`“${objective.sentence}”`}</Text>
            <Text style={styles.note}>
              {`Found in ${sectionDisplayName(objective.section, sections)}. The Methodology, Results, Discussion and Conclusion are each checked against it (see "Cross-Section Pairs").`}
            </Text>
          </View>
        </View>
      ) : null}

      <ObjectiveTraceBox trace={result.pairing?.objective_trace} sections={sections} />

      <Text style={styles.allLabel}>All pairings</Text>

      {/* Only old reports compared neighbouring sections; the website no longer lists them. */}
      {neighbours.length > 0 ? (
        <CheckedList kind="next" title="Neighbor Pairs" counts={counts.next} open={openList === 'next'} onToggle={() => toggleList('next')}>
          <View style={styles.pairs}>{neighbours.map(card)}</View>
        </CheckedList>
      ) : null}

      {!cross.length ? <Text style={styles.note}>Your paper has no Cross-Section Pairs.</Text> : null}
      {cross.length > 0 ? (
        <CheckedList kind="far" title="Cross-Section Pairs" counts={counts.far} open={openList === 'far'} onToggle={() => toggleList('far')}>
          <View style={styles.pairs}>
            {groups.map(([name, pairs]) => {
              if (pairs.length === 1) { return card(pairs[0]); }
              const open = openGroup === name;
              const verdict = worstVerdict(pairs, rowOf);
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

      {/* The website's "See every section" under the pairings; only reports with a ledger carry the data for it. */}
      <CoverageList result={result} ledger={result.scoring?.ledger} />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { gap: 10 },
  summary: { gap: 10 },
  summaryPad: { padding: 14, gap: 8 },
  sumLabel: { fontFamily: fonts.sans[800], fontSize: 11, letterSpacing: 0.6 },
  blocks: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 },
  block: { minWidth: 40, height: 34, borderRadius: 10, paddingHorizontal: 10, textAlign: 'center', textAlignVertical: 'center', fontFamily: fonts.sans[800], fontSize: 15, lineHeight: 34, overflow: 'hidden' },
  blockIndigo: { backgroundColor: '#EEEDFF', color: brand.primary },
  blockRose: { backgroundColor: '#FFE4E9', color: '#E11D48' },
  blockSolid: { backgroundColor: brand.primary, color: '#FFFFFF' },
  minus: { fontFamily: fonts.sans[700], fontSize: 14, color: '#9A98AE' },
  problemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: brand.softLine },
  problemPoints: { minWidth: 46, textAlign: 'center', overflow: 'hidden', borderRadius: 999, paddingVertical: 3, fontFamily: fonts.sans[800], fontSize: 11.5, color: '#E11D48', backgroundColor: '#FFE4E9' },
  problemText: { flex: 1, minWidth: 0, gap: 2 },
  okLine: { fontFamily: fonts.sans[600], fontSize: 12.5, lineHeight: 18, color: brand.label },
  moreLink: { fontFamily: fonts.sans[700], fontSize: 12, color: brand.primary, paddingTop: 2 },
  warnNote: { borderRadius: 12, backgroundColor: '#FFFBEB', paddingHorizontal: 12, paddingVertical: 9, fontFamily: fonts.sans[700], fontSize: 12, lineHeight: 17, color: '#92400E' },
  allLabel: { marginTop: 6, fontFamily: fonts.sans[800], fontSize: 11, letterSpacing: 0.6, color: brand.hint, textTransform: 'uppercase' },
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
