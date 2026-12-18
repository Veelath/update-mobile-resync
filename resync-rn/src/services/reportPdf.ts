// The downloadable report on the phone: the same PDF as the website's (src/lib/reportPdf.ts), drawn from the scan result with a fixed
// template. Order: the score report first (score, how it was made, scores by section, findings, recommendations, citations, the
// traceability appendix), then the manuscript text from the report's stored sections (the phone does not keep the Word file).
// Every page links to the Resync site. Kept in step with the website's file: change both together.
// The phone keeps two of its own improvements: the Issue column wraps the whole explanation, and long pair names wrap too.
import { jsPDF } from 'jspdf';
import { CATEGORY_ORDER, LINK_COST, MAX_CHARGED_LINKS, PAIR_TYPE_LABELS, PROBLEM_COST, RULE_LABELS, areaFormula, hasNoScore, lostText, overallSteps, pairPoints,
  pairVerdict, passageWhere, roleGroups, scoringVersionNote, sectionScores, wholePercent } from '../data/traceability';
import { RESULT_LABEL, coverageLine, deductionsOf, inScore, ledgerOf, scoreNotes } from '../data/ledger';
import type { LedgerRow } from '../data/scans';
import { clearPairs, plainText, GROUP_NAMES } from './reportPdfShared';
import { pairLabel } from '../lib/pairLabel';
import type { DimensionBreakdown, V7ScanResponse } from './reportPdfShared';

export const RESYNC_SITE = 'https://resync-web-m.onrender.com';

export interface PdfCitation { ref: string; status: string; noLink?: boolean }

const INDIGO: [number, number, number] = [26, 31, 204];
const NAVY: [number, number, number] = [11, 15, 61];
const GREY: [number, number, number] = [75, 82, 117];
const SOFT: [number, number, number] = [246, 247, 251];
const LINE: [number, number, number] = [223, 229, 245];
const GREEN: [number, number, number] = [18, 161, 80];
const AMBER: [number, number, number] = [217, 140, 6];
const RED: [number, number, number] = [225, 29, 72];

/** Standard PDF fonts cover Latin text only; anything else is swapped for a close plain character, or a question mark. */
export function pdfSafe(value: string | null | undefined): string {
  const swaps: Record<string, string> = { '→': '->', '←': '<-', '↔': '<->', '≥': '>=', '≤': '<=', '≠': '!=', '≈': '~', '−': '-', '‑': '-', '✦': '*', '✓': 'v', '✗': 'x',
    'β': 'beta', 'α': 'alpha', 'χ': 'chi', 'σ': 'sigma', 'μ': 'mu', 'Δ': 'Delta', ' ': ' ', '​': '', '﻿': '' };
  return (value ?? '').replace(/[^\x00-\xFF‘’“”–—•…€]/g, ch => swaps[ch] ?? '?').replace(/\r/g, '');
}

// Whole numbers only (owner decision 2026-12-01), as on the results page.
const pct = (value: number) => wholePercent(value);
const trim = (value: string, max: number) => value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;

function bandColor(band: string): [number, number, number] { return band === 'Strong' ? GREEN : band === 'Solid' ? AMBER : RED; }
function scoreColor(score: number): [number, number, number] { return score >= 85 ? GREEN : score >= 70 ? AMBER : RED; }

/** One Overall Score (a pairing ledger): the verdict of each pairing, from its ledger row. */
const LEDGER_VERDICT: Record<string, string> = { aligned: 'Clear', duplicate: 'Already counted', held: 'Not confirmed', not_evaluated: 'Not reviewed', not_selected: 'Not reviewed', outside_lists: 'Clear' };

/** Each step from 100 to the score, from the ledger's problems (the website's wording). */
function ledgerSteps(result: V7ScanResponse, ledger: LedgerRow[]): string[] {
  const steps = ['The score starts at 100.'];
  for (const row of deductionsOf(ledger)) steps.push(`Minus ${row.points} for the ${row.severity} problem between ${row.section_a} and ${row.section_b}${row.charged ? ` (labelled ${row.charged})` : ''}.`);
  steps.push(result.scoring?.no_score ? 'No score: nothing could be scored.' : `The score is ${Math.round(result.overall_coherence_score)}.`);
  return steps;
}

/** The score's rules in words, picked by the basis of the scored areas: the report says the rules it was really scored with. */
function howTheScoreIsMade(result: V7ScanResponse, breakdown: DimensionBreakdown | undefined): string {
  if (ledgerOf(result)) return 'The score starts at 100. Each confirmed problem takes points off: Critical 15, Moderate 5, Minor 1. These values are Resync\'s own choice, not yet validated by experts. A problem counts only when it quotes your paper word for word. Levels: 100 is Perfect, 95 or more is Excellent, 90 or more is Strong, 70 to 89 is Solid, below 70 is Needs revision.';
  const basis = Object.values(breakdown ?? {}).filter(entry => entry.score !== 'N/A').find(entry => entry.basis)?.basis;
  if (basis === 'fixed_cost') {
    const critical = result.scoring?.caps?.find(cap => cap.grade === 'Critical')?.ceiling ?? 69;
    const moderate = result.scoring?.caps?.find(cap => cap.grade === 'Moderate')?.ceiling ?? 84;
    return `Every pair of sections is checked in four areas. Each area starts at 100. Every problem the review verified with an exact quote from the manuscript costs a fixed amount, however long the paper is: Critical ${PROBLEM_COST.Critical}, Moderate ${PROBLEM_COST.Moderate}, Minor ${PROBLEM_COST.Minor}. `
      + `A missing link between two neighbouring parts costs Logical Support ${LINK_COST} points, for at most ${MAX_CHARGED_LINKS} of them. A pair the AI review could not finish keeps an estimate from the model's rating. `
      + `The overall score is the average of the applicable areas, rounded up. Finally, any verified Critical finding caps the overall score at ${critical} and any verified Moderate finding at ${moderate}. `
      + 'Bands: 85 or more is Strong, 70 to 84 is Solid, below 70 is Needs Revision.';
  }
  if (basis === 'points_over_checks') {
    return 'Your paper is checked in Neighbor Pairs (each part with the part right after it), in Objective Pairs (the Methodology, '
      + 'Results, Discussion and Conclusion against your objective), and in Cross-Section Pairs (for example the Methods and the Results). '
      + 'Each of the four areas has 100 points, shared equally by its checks. A check loses nothing when the parts agree, half its share '
      + 'for a small difference, three quarters for a mismatch and all of it for a serious one; two neighbouring parts rated below 50% in an '
      + 'area are weakly connected and lose most of their share. A problem only counts when it quotes your paper word for word, whether the AI review or a fixed '
      + 'rule found it. The overall score is the average of the areas that '
      + 'apply, at most 99 when anything was found. A Critical finding caps it at 69 and a Moderate finding at 84. Bands: 85 or more is Strong, '
      + '70 to 84 is Solid, below 70 is Needs Revision.';
  }
  // Reports scored before the basis was recorded: the rules of that time, in two halves.
  return 'Every pair of sections is checked on four categories. Each check is worth 1 point: a pass earns 1, a Minor contradiction 0.5, a Moderate one 0.25, a Critical one 0, '
    + 'and a pair the AI review could not check keeps its own model rating (up to 0.5). A pair the AI review cleared earns a full point, however the model rated it: the score only drops for a problem the AI verified with an exact quote. Each category has two groups, checks between neighbouring sections (flow) and checks between far-apart '
    + 'sections that must agree (cross-sections). The two groups count for half each: category score = (flow rate + cross-section rate) / 2. The overall score is the average of the applicable '
    + 'categories, rounded up. Bands: 85 or more is Strong, 70 to 84 is Solid, below 70 is Needs Revision. A finding only counts when it has an exact quote from the manuscript.';
}

export function reportFileName(title: string): string {
  const safeName = pdfSafe(title).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'manuscript';
  return `Resync-report-${safeName}.pdf`;
}

export function buildReportPdf(result: V7ScanResponse, title: string, citations: PdfCitation[], locked = false): jsPDF {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 42;
  const bottom = H - 54;
  const inner = W - M * 2;
  let y = M + 10;

  const color = (c: [number, number, number]) => doc.setTextColor(c[0], c[1], c[2]);
  const fill = (c: [number, number, number]) => doc.setFillColor(c[0], c[1], c[2]);
  const stroke = (c: [number, number, number]) => doc.setDrawColor(c[0], c[1], c[2]);
  const newPage = () => { doc.addPage(); y = M + 10; };
  const need = (height: number) => { if (y + height > bottom) newPage(); };

  /** Wrapped text at the current position; returns the height used. */
  function text(value: string, opts: { size?: number; bold?: boolean; italic?: boolean; color?: [number, number, number]; x?: number; width?: number; gap?: number; lineHeight?: number } = {}) {
    const size = opts.size ?? 10;
    doc.setFont('helvetica', opts.bold ? 'bold' : opts.italic ? 'italic' : 'normal');
    doc.setFontSize(size);
    color(opts.color ?? NAVY);
    const x = opts.x ?? M;
    const lines = doc.splitTextToSize(pdfSafe(value), opts.width ?? inner - (x - M)) as string[];
    const lineHeight = opts.lineHeight ?? size * 1.38;
    for (const line of lines) {
      need(lineHeight);
      doc.text(line, x, y + size);
      y += lineHeight;
    }
    y += opts.gap ?? 0;
  }

  function heading(value: string) {
    need(46);
    y += 8;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); color(INDIGO);
    doc.text(pdfSafe(value), M, y + 14);
    y += 20;
    stroke(INDIGO); doc.setLineWidth(1.4); doc.line(M, y, W - M, y);
    y += 10;
  }

  function bar(x: number, width: number, value: number, c: [number, number, number], height = 7) {
    fill(LINE); doc.roundedRect(x, y, width, height, height / 2, height / 2, 'F');
    const filled = Math.max(0, Math.min(100, value)) / 100 * width;
    if (filled > 0) { fill(c); doc.roundedRect(x, y, Math.max(filled, height), height, height / 2, height / 2, 'F'); }
  }

  const breakdown: DimensionBreakdown | undefined = result.dimension_breakdown ?? result.score_breakdown.dimension_breakdown ?? undefined;
  // One Overall Score: the pairings and what each cost. The four categories only label them, so no category is drawn as a score.
  const ledger = ledgerOf(result);
  const overall = Math.round(result.overall_coherence_score);
  const band = result.score_breakdown.band;
  const date = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const status = result.ai_synthesis?.review_status;
  const provisional = (status?.unreviewed ?? 0) > 0;
  const noScore = hasNoScore(result, breakdown);   // nothing could be scored: 'No score', never a 0 that looks like a result

  // ---------------------------------------------------------------- cover block
  fill(INDIGO); doc.rect(0, 0, W, 112, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(255, 255, 255);
  doc.text('Resync', M, 38);
  doc.setFontSize(23); doc.text('Manuscript Coherence Report', M, 68);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5);
  const titleLines = doc.splitTextToSize(pdfSafe(title), inner) as string[];
  doc.text(titleLines.slice(0, 2), M, 88);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
  doc.setFont('helvetica', 'normal'); doc.text(date, W - M, 52, { align: 'right' });
  y = 132;

  // ---------------------------------------------------------------- overall score
  fill(SOFT); doc.roundedRect(M, y, inner, 96, 10, 10, 'F');
  const bc = noScore ? GREY : bandColor(band);
  fill(bc); doc.circle(M + 52, y + 48, 38, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(32);
  doc.text(noScore ? '-' : String(overall), M + 52, y + 56, { align: 'center' });
  doc.setFontSize(9); doc.text('/ 100', M + 52, y + 70, { align: 'center' });
  doc.setFont('helvetica', 'bold'); doc.setFontSize(17); color(NAVY);
  doc.text(noScore ? 'No score' : `${band} coherence`, M + 108, y + 36);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); color(GREY);
  const cap = result.scoring?.score_cap;
  const version = scoringVersionNote(result).text;
  const note = noScore ? `No score: nothing in this paper could be compared and scored. ${version}`
    : cap?.applied ? `${cap.note}. The traceability appendix shows every step. ${version}`
      : `Overall score = the average of the applicable category scores below, rounded up. ${result.sections_analyzed.length} sections were compared. ${version}`;
  const noteLines = doc.splitTextToSize(note, inner - 126) as string[];
  doc.text(noteLines, M + 108, y + 54);
  y += 112;
  if (provisional) {
    text(`Provisional: ${status!.unreviewed} section ${status!.unreviewed === 1 ? 'pair was' : 'pairs were'} not AI-reviewed, so ${status!.unreviewed === 1 ? 'its check uses' : 'their checks use'} the model's rating alone.`,
      { italic: true, color: AMBER, size: 9.5, gap: 4 });
  }
  if (locked) text('This is the preview of the report. The full report includes every section and recommendation.', { italic: true, color: GREY, size: 9.5, gap: 4 });

  // ---------------------------------------------------------------- category cards
  if (!ledger) heading('Score by category');
  const cardW = (inner - 12) / 2;
  const cardH = 118;
  if (!ledger) CATEGORY_ORDER.forEach(({ name, label }, index) => {
    if (index % 2 === 0) need(cardH + 10);
    const x = M + (index % 2) * (cardW + 12);
    const top = y;
    stroke(LINE); doc.setLineWidth(0.8); fill([255, 255, 255]); doc.roundedRect(x, top, cardW, cardH, 8, 8, 'FD');
    const entry = breakdown?.[name];
    const applicable = entry && entry.score !== 'N/A';
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); color(NAVY);
    doc.text(label, x + 12, top + 20);
    if (!applicable) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); color(GREY);
      doc.text('Not applicable', x + 12, top + 44);
      doc.text(name === 'evidence_consistency' ? 'No numbers to compare in this paper.' : 'Not enough text to check.', x + 12, top + 58);
    } else {
      const score = entry!.score as number;
      doc.setFontSize(20); color(scoreColor(score));
      doc.text(`${pct(score)}%`, x + 12, top + 46);
      const save = y; y = top + 54; bar(x + 12, cardW - 24, score, scoreColor(score)); y = save;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); color(GREY);
      let line = top + 80;
      for (const kind of ['flow', 'cross'] as const) {
        const half = entry![kind];
        if (!half?.items) continue;
        const label2 = GROUP_NAMES[name][kind];
        const credit = half.credit != null ? ` · ${pct(half.credit / half.items * 100)}%` : '';
        doc.text(`${label2} ${half.passed}/${half.items}${credit}`, x + 12, line);
        line += 11;
      }
      const formula = areaFormula(entry!);
      if (formula) { doc.setFont('helvetica', 'bold'); doc.text(pdfSafe(formula), x + 12, line + 1); }
    }
    if (index % 2 === 1 || index === CATEGORY_ORDER.length - 1) y = top + cardH + 12;
  });

  heading('How the score is made');
  if (ledger) {
    const coverage = coverageLine(result);
    if (coverage) text(`${coverage}.`, { size: 9.5, gap: 3 });
    for (const note of scoreNotes(result)) text(note, { size: 9.5, color: AMBER, gap: 2 });
    const lostRows = deductionsOf(ledger);
    if (lostRows.length) {
      text('Points taken off', { size: 10.5, bold: true, gap: 2 });
      lostRows.forEach(row => text(`-${row.points}  ${row.severity}: ${pairLabel(row)}${row.charged ? ` (labelled ${row.charged})` : ''}`, { size: 9.5, gap: 1 }));
    } else text('No problem was found in the evaluated pairings, so no points were taken off.', { size: 9.5, gap: 2 });
    y += 4;
  }
  text(howTheScoreIsMade(result, breakdown), { size: 9.5, color: GREY, gap: 6 });

  // ---------------------------------------------------------------- scores by section
  // A pair with no counted check has no points to share out: it is skipped, so no section score is 0 out of 0 (NaN).
  const perSection = ledger ? [] : sectionScores(result.manuscript_flow.filter(pair => (pairPoints(pair)?.total ?? 0) > 0));   // a section score would be a second score beside the Overall Score
  if (perSection.length) {
    heading('Scores by section');
    text('The share of points each section earned over all the checks it takes part in, by the same rules as the score. A lower score shows where the paper fits together least well.', { size: 9.5, color: GREY, gap: 4 });
    for (const row of perSection) {
      need(20);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); color(NAVY);
      doc.text(trim(pdfSafe(row.name), 44), M, y + 8);
      const save = y;
      y = save + 1; bar(M + 230, inner - 290, row.score, scoreColor(row.score), 7); y = save;
      doc.setFont('helvetica', 'bold'); color(scoreColor(row.score));
      doc.text(`${pct(row.score)}%`, W - M, y + 8, { align: 'right' });
      y += 19;
    }
    y += 4;

    need(40);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); color(NAVY);
    doc.text('Section pairs', M, y + 10); y += 18;
    const colX = [M, M + 165, M + 232, M + 302, M + 362];
    const head = () => {
      fill(INDIGO); doc.rect(M, y, inner, 17, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(255, 255, 255);
      ['Sections compared', 'Type', 'Points', 'Result', 'Issue'].forEach((label, i) => doc.text(label, colX[i] + 4, y + 12));
      y += 17;
    };
    head();
    const hasFailures = breakdown && Object.values(breakdown).some(entry => Array.isArray(entry.failures));
    const advice = result.recommendations.filter(rec => plainText(rec.recommended_revision).trim()).slice(0, locked ? 2 : undefined);
    const classified = clearPairs(result.manuscript_flow, order => advice.some(rec => rec.pair_order === order), result.manuscript_sections, breakdown);
    result.manuscript_flow.forEach((pair, index) => {
      const pts = pairPoints(pair);
      const share = pts && pts.total > 0 ? pts.earned / pts.total : null;
      const label = `${pair.section_a} -> ${pair.section_b}`;
      const small = classified.small.find(item => item.pair === pair);
      const row = ledger?.find(item => item.order === pair.order);
      const verdict = row ? (row.result === 'problem' ? row.severity ?? 'Problem' : LEDGER_VERDICT[row.result] ?? RESULT_LABEL[row.result]) : !hasFailures ? (pair.severity == null ? 'Not reviewed' : pair.severity === 'None' ? (share != null && share < 0.85 ? 'Weak link' : 'Clear') : pair.severity)
        : pair.severity == null ? 'Not reviewed' : small ? 'Small issue' : classified.clear.includes(pair) ? 'All clear'
        : pair.severity === 'None' && advice.some(rec => rec.pair_order === pair.order) ? 'Missing link' : pair.severity === 'None' ? 'Not reviewed' : pair.severity;
      const issue = row ? (row.evidence?.[0]?.quote ?? '') : small ? small.categories.join(', ') : pair.severity && pair.severity !== 'None' ? (pair.explanation?.highlighted_inconsistencies?.[0]?.what ?? pair.explanation?.link_summary ?? '') : '';
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
      const issueLines = doc.splitTextToSize(pdfSafe(issue), W - M - colX[4] - 8) as string[];
      const labelLines = doc.splitTextToSize(pdfSafe(label), colX[1] - colX[0] - 8) as string[];
      const rowHeight = Math.max(21, Math.max(issueLines.length, labelLines.length) * 10 + 8);
      if (y + rowHeight > bottom) { newPage(); head(); }
      if (index % 2 === 0) { fill(SOFT); doc.rect(M, y, inner, rowHeight, 'F'); }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); color(NAVY);
      doc.text(labelLines, colX[0] + 4, y + 14);
      doc.text(pair.adjacent === false ? 'Cross-section' : 'Transition', colX[1] + 4, y + 14);
      if (row) { if (row.result === 'problem') { doc.setFont('helvetica', 'bold'); color(RED); doc.text(`-${row.points} points`, colX[2] + 4, y + 14); } }
      else if (pts && pts.total > 0 && share != null) { doc.setFont('helvetica', 'bold'); color(scoreColor(share * 100)); doc.text(`${pct(pts.earned)}/${pts.total} (${Math.round(share * 100)}%)`, colX[2] + 4, y + 14); }
      doc.setFont('helvetica', 'bold'); color(verdict === 'Clear' || verdict === 'All clear' ? GREEN : ['Not reviewed', 'Already counted', 'Not confirmed'].includes(verdict) ? GREY : verdict === 'Minor' || verdict === 'Weak link' || verdict === 'Small issue' || verdict === 'Missing link' ? AMBER : RED);
      doc.text(verdict, colX[3] + 4, y + 14);
      doc.setFont('helvetica', 'normal'); color(GREY);
      doc.text(issueLines, colX[4] + 4, y + 14);
      y += rowHeight;
    });
    y += 8;
  }

  // ---------------------------------------------------------------- findings
  heading('Findings');
  if (!result.inconsistencies.length) {
    text('No contradictions between sections were confirmed with a quote from the manuscript.', { size: 10, color: GREY, gap: 4 });
  }
  result.inconsistencies.forEach(item => {
    need(70);
    const pair = result.manuscript_flow.find(entry => entry.order === item.pair_order);
    const severity = pair?.severity && pair.severity !== 'None' ? pair.severity : 'Issue';
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); color(severity === 'Minor' ? AMBER : RED);
    doc.text(`${severity}`, M, y + 10);
    color(NAVY); doc.text(trim(pdfSafe(`${item.section_a} <-> ${item.section_b}`), 70), M + 52, y + 10);
    y += 16;
    if (ledger && item.pair_order != null && !inScore(ledger, item.pair_order)) text('Not confirmed and not counted in your score.', { size: 9, color: GREY, x: M + 52, gap: 1 });
    text(item.explanation_what, { size: 10, bold: true, x: M + 52, gap: 1 });
    text(item.explanation_why, { size: 9.5, color: GREY, x: M + 52, gap: 2 });
    for (const quote of item.evidence_quotes.slice(0, 2)) {
      text(`${quote.section}: "${trim(quote.text, 320)}"`, { size: 9, italic: true, color: GREY, x: M + 52, gap: 1 });
    }
    y += 8;
  });

  // ---------------------------------------------------------------- recommendations
  heading('Recommendations');
  if (!result.recommendations.length) text('No recommendations: nothing needs to change.', { size: 10, color: GREY, gap: 4 });
  // What the score counts comes first; the AI's other notes follow under their own warning (a ledger report).
  const counted = (rec: { pair_order?: number }) => inScore(ledger, rec.pair_order ?? -1);
  const listedAdvice = ledger ? [...result.recommendations].sort((a, b) => Number(counted(b)) - Number(counted(a))) : result.recommendations;
  listedAdvice.forEach((rec, index) => {
    need(80);
    if (ledger && !counted(rec) && (index === 0 || counted(listedAdvice[index - 1]))) text('Other AI notes, not counted in your score. They were not confirmed and can be wrong: read both places before changing anything.', { size: 9.5, bold: true, color: GREY, gap: 6 });
    const sectionName = rec.section ?? rec.section_b;
    const isNote = rec.kind === 'note';
    fill(rec.kind === 'add' ? GREEN : isNote ? AMBER : INDIGO); doc.roundedRect(M, y + 1, 34, 14, 4, 4, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(255, 255, 255);
    doc.text(rec.kind === 'add' ? 'ADD' : isNote ? 'NOTE' : 'EDIT', M + 17, y + 11, { align: 'center' });
    doc.setFontSize(10); color(NAVY);
    doc.text(trim(pdfSafe(`${index + 1}. ${sectionName}`), 70), M + 42, y + 11);
    y += 20;
    if (rec.issue) text(`Why: ${rec.issue}`, { size: 9.5, color: GREY, x: M + 42, gap: 1 });
    if (rec.kind === 'add') {
      text(`Go to the ${rec.placement === 'start' ? 'beginning' : 'end'} of "${sectionName}" and add:`, { size: 9.5, x: M + 42, gap: 1 });
    } else if (isNote) {
      text(`In "${sectionName}":`, { size: 9.5, x: M + 42, gap: 1 });
      if (rec.original_sentence) text(`"${trim(rec.original_sentence, 360)}"`, { size: 9.5, italic: true, x: M + 42, gap: 1 });
      text('What to do:', { size: 9.5, x: M + 42, gap: 1 });
      text(rec.recommended_revision, { size: 10, bold: true, x: M + 42, gap: 8 });
      return;
    } else if (rec.original_sentence) {
      text(`Find: "${trim(rec.original_sentence, 360)}"`, { size: 9.5, italic: true, x: M + 42, gap: 1 });
      text('Change to:', { size: 9.5, x: M + 42 });
    }
    text(rec.recommended_revision, { size: 10, bold: true, x: M + 42, color: GREEN, gap: 8 });
  });

  // ---------------------------------------------------------------- citations
  heading('Citations');
  if (locked) {
    text(`${result.access?.locked_counts.citations ?? 0} citations were checked. The full report lists them.`, { size: 10, color: GREY, gap: 4 });
  } else if (!citations.length) {
    text('No citations were found.', { size: 10, color: GREY, gap: 4 });
  } else {
    const label: Record<string, string> = { public: 'Accessible', private: 'Inaccessible' };
    const counts = citations.reduce<Record<string, number>>((all, c) => ({ ...all, [c.status]: (all[c.status] ?? 0) + 1 }), {});
    text(`${citations.length} checked: ${counts.public ?? 0} accessible, ${counts.private ?? 0} inaccessible.`, { size: 10, gap: 4 });
    citations.forEach((citation, index) => text(`${index + 1}. ${citation.ref} (${citation.noLink ? 'no link to check' : label[citation.status] ?? citation.status})`, { size: 8.5, color: GREY, gap: 2 }));
  }

  // ---------------------------------------------------------------- traceability appendix
  // Everything needed to check the score by hand: the rules used, each step from checks to the overall score, the cap, every pair
  // with why it was compared and what it cost, the sections left out and what the score could not cover. Locations only, no text,
  // so the appendix is the same in the preview and the full report.
  if (result.scoring || result.pairing) {
    newPage();
    heading('Traceability appendix');
    const scoring = result.scoring;
    const pairing = result.pairing;
    text(`Pairing rules ${pairing?.rules_version ?? '(not recorded)'} · scoring rules ${scoring?.scoring_version ?? '(not recorded)'}. Pairs are chosen by fixed rules, not by the model.`, { size: 9.5, color: GREY, gap: 6 });

    text('How the overall score was made', { size: 11, bold: true, gap: 2 });
    (ledger ? ledgerSteps(result, ledger) : overallSteps(result, breakdown)).forEach((step, index) => text(`${index + 1}. ${step}`, { size: 9.5, gap: 1 }));
    if (scoring?.formula) text(scoring.formula, { size: 8.5, color: GREY, gap: 6 });

    if (breakdown && !ledger) {
      text('Each category', { size: 11, bold: true, gap: 2 });
      for (const { name, label } of CATEGORY_ORDER) {
        const entry = breakdown[name];
        if (!entry) continue;
        if (entry.score === 'N/A') { text(`${label}: ${entry.na_reason ?? 'Not applicable'}.`, { size: 9.5, gap: 2 }); continue; }
        const formula = areaFormula(entry);
        text(`${label}: ${pct(entry.score as number)}%${formula ? ` = ${formula.replace(/ = [\d.]+%$/, '')}` : ''}`, { size: 9.5, bold: true, gap: 1 });
        const grouped = roleGroups(result.manuscript_flow, name).filter(group => group.pairs.length > 1);
        if (grouped.length) text(`Grouped far-apart pairs (each group counts once, at its lowest score): ${grouped.map(group => `${group.group}: ${group.pairs.join(', ')} via ${group.counted}`).join('; ')}.`, { size: 8.5, color: GREY, gap: 1 });
        if (entry.failures?.length) text(`Points lost: ${entry.failures.map(failure => `P${failure.order} ${lostText((1 - (failure.credit ?? 0)) * 100 / Math.max(1, entry.items ?? 1))} (${RULE_LABELS[failure.rule ?? ''] ?? failure.reason})`).join('; ')}.`, { size: 8.5, color: RED, gap: 1 });
        y += 3;
      }
    }

    need(40);
    text('Every compared pair', { size: 11, bold: true, gap: 3 });
    const cols = [M, M + 34, M + 250, M + 330, M + 420];
    const head = () => {
      fill(INDIGO); doc.rect(M, y, inner, 17, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(255, 255, 255);
      ['Pair', 'Sections', 'Type', 'Result', 'Cost to the score'].forEach((label, i) => doc.text(label, cols[i] + 4, y + 12));
      y += 17;
    };
    head();
    result.manuscript_flow.forEach((pair, index) => {
      const row = ledger?.find(item => item.order === pair.order);
      const verdict = pairVerdict(pair, row);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
      const sectionLines = doc.splitTextToSize(pdfSafe(`${pair.section_a} <-> ${pair.section_b}`), cols[2] - cols[1] - 8) as string[];
      const rowHeight = Math.max(19, sectionLines.length * 10 + 8);
      if (y + rowHeight > bottom) { newPage(); head(); }
      if (index % 2 === 0) { fill(SOFT); doc.rect(M, y, inner, rowHeight, 'F'); }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); color(INDIGO);
      doc.text(pair.pair_id ?? `P${pair.order}`, cols[0] + 4, y + 13);
      doc.setFont('helvetica', 'normal'); color(NAVY);
      doc.text(sectionLines, cols[1] + 4, y + 13);
      doc.text(PAIR_TYPE_LABELS[pair.pair_type ?? (pair.adjacent === false ? 'cross_section' : 'neighbour')] ?? '', cols[2] + 4, y + 13);
      doc.setFont('helvetica', 'bold'); color(verdict.tone === 'red' ? RED : verdict.tone === 'orange' || verdict.tone === 'blue' ? AMBER : verdict.tone === 'green' ? GREEN : GREY);
      doc.text(verdict.label, cols[3] + 4, y + 13);
      doc.setFont('helvetica', 'normal'); color(NAVY);
      const lost = ledger ? row?.points : pair.score_trace?.points_lost;
      doc.text(lost ? lostText(lost) : lost === 0 ? 'none' : '-', cols[4] + 4, y + 13);
      y += rowHeight;
    });
    y += 8;

    const costly = result.manuscript_flow.filter(pair => ledger ? (ledger.find(item => item.order === pair.order)?.points ?? 0) > 0 : (pair.score_trace?.points_lost ?? 0) > 0 || (pair.severity && pair.severity !== 'None'));
    if (costly.length) {
      text('Pairs with an issue or a cost', { size: 11, bold: true, gap: 2 });
      for (const pair of costly) {
        need(60);
        text(`${pair.pair_id ?? `P${pair.order}`}: ${pair.section_a} <-> ${pair.section_b}`, { size: 9.5, bold: true, gap: 1 });
        if (pair.pair_reason) text(`Why compared: ${pair.pair_reason}`, { size: 8.5, color: GREY, gap: 0 });
        if (pair.relationship_checked) text(`What is checked: ${pair.relationship_checked}`, { size: 8.5, color: GREY, gap: 0 });
        if (pair.explanation?.severity_rule) text(`Grade: ${pair.explanation.severity_rule}`, { size: 8.5, color: GREY, gap: 0 });
        const rows = CATEGORY_ORDER.map(({ name, label }) => ({ label, check: pair.score_trace?.checks?.[name] })).filter(row => row.check?.counted);
        if (rows.length && !ledger) text(`Points: ${rows.map(row => `${row.label} ${(row.check!.category_points_lost ?? 0) > 0.005 ? lostText(row.check!.category_points_lost ?? 0) : 'no points lost'} (${RULE_LABELS[row.check!.rule] ?? row.check!.rule})`).join('; ')}.`, { size: 8.5, gap: 0 });
        if (pair.compared_passages) text(`Compared text: ${passageWhere(pair.compared_passages.section_a)}; ${passageWhere(pair.compared_passages.section_b)}.`, { size: 8.5, color: GREY, gap: 0 });
        if (pair.subject_check) text(`Same-study check: ${pair.subject_check.reason ?? (pair.subject_check.accepted ? 'confirmed' : 'overruled')}`, { size: 8.5, color: GREY, gap: 0 });
        y += 6;
      }
    }

    if (pairing) {
      text('Sections left out and pairs not compared', { size: 11, bold: true, gap: 2 });
      if (!pairing.excluded_sections?.length) text('No section was left out.', { size: 9, gap: 1 });
      pairing.excluded_sections?.forEach(item => text(`${item.name}: ${item.reason}`, { size: 9, gap: 1 }));
      text(`${pairing.pairs_not_compared?.length ?? 0} possible pairs were not compared, each for a stated reason (for example: not a Neighbor, Objective or Cross-Section Pair).`, { size: 9, color: GREY, gap: 6 });
    }
    if (scoring?.limitations?.length) {
      text('What this score could not cover', { size: 11, bold: true, gap: 2 });
      scoring.limitations.forEach(item => text(`- ${item}`, { size: 9, gap: 1 }));
      y += 4;
    }
    if (scoring) {
      text('Severity rulebook and score caps', { size: 11, bold: true, gap: 2 });
      Object.entries(scoring.severity_rulebook ?? {}).forEach(([grade, rule]) => text(`${grade}: ${rule}`, { size: 8.5, color: GREY, gap: 1 }));
      scoring.caps?.forEach(item => text(`Cap: any verified ${item.grade} finding keeps the overall score at or below ${item.ceiling} (${item.band}).`, { size: 8.5, color: GREY, gap: 1 }));
    }
  }

  // ---------------------------------------------------------------- the manuscript text, after the score report
  newPage();
  heading('Manuscript text');
  text('The text that was scanned, section by section.', { size: 9.5, color: GREY, gap: 4 });
  const sections = result.manuscript_sections ?? [];
  sections.forEach(section => {
    if (section.text == null && !section.blocks) {
      need(30);
      text(section.display_name || section.name, { size: 12, bold: true, gap: 2 });
      text('Part of the full report.', { size: 9.5, italic: true, color: GREY, gap: 6 });
      return;
    }
    need(48);
    y += 6;
    text(section.display_name || section.name, { size: 12, bold: true, color: INDIGO, gap: 3 });
    const blocks = section.blocks?.length ? section.blocks : (section.text ?? '').split(/\n+/).filter(Boolean).map(line => ({ type: 'paragraph' as const, text: line }));
    for (const block of blocks) {
      if (block.type === 'paragraph') text(block.text, { size: 9.5, gap: 4, lineHeight: 13.2 });
      else block.rows.forEach(row => text(row.join('  |  '), { size: 8.5, color: GREY, gap: 1 }));
    }
  });

  // ---------------------------------------------------------------- header and footer on every page
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    if (page > 1) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); color(INDIGO);
      doc.text('Resync', M, 28);
      doc.setFont('helvetica', 'normal'); color(GREY);
      doc.text(trim(pdfSafe(title), 70), W - M, 28, { align: 'right' });
      stroke(LINE); doc.setLineWidth(0.6); doc.line(M, 34, W - M, 34);
    }
    stroke(LINE); doc.setLineWidth(0.6); doc.line(M, H - 40, W - M, H - 40);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); color(GREY);
    doc.setFont('helvetica', 'normal'); color(INDIGO);
    doc.textWithLink(RESYNC_SITE, W / 2, H - 25, { url: RESYNC_SITE, align: 'center' });
    color(GREY);
    doc.text(`Page ${page} of ${pages}`, W - M, H - 25, { align: 'right' });
  }
  return doc;
}

/** The finished PDF as base64 text, which is what the phone writes to a file. */
export function reportPdfBase64(result: V7ScanResponse, title: string, citations: PdfCitation[], locked = false): string {
  const uri = buildReportPdf(result, title, citations, locked).output('datauristring');
  return uri.slice(uri.indexOf('base64,') + 'base64,'.length);
}
