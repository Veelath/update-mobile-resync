// Reads a manuscript template the way the website does: the same checks and the same headings. The phone reads the
// .docx XML itself (the website uses mammoth), so a heading comes from its Word style, and a typed or table contents
// page is read from its tabs and rows.
import { strFromU8, unzipSync } from 'fflate';
import { base64ToBytes, flag, paragraphText, readBase64 } from './wordDoc';

export interface TemplateChapter { id: string; title: string; sections: string[] }

/** The chapters read from a template, and every line of it that can show whether it is a template at all. */
export interface ParsedTemplate { chapters: TemplateChapter[]; lines: string[]; twoColumn?: boolean }

export interface TemplateFileRead extends ParsedTemplate { error?: string }

export const NOT_A_TEMPLATE_MESSAGE = 'Could not read this template because it is not a manuscript template. A template lists your school\'s chapter and section headings, including Methodology and at least two others, for example Introduction, Related Literature, Results or Conclusion. No template will be sent.';
export const TWO_COLUMN_MESSAGE = 'Could not read this document because it contains a two-column structure.';
export const NOT_ENGLISH_MESSAGE = 'Could not read this document because it contains an unsupported language.';

// ---- Is it English? (port of the teammate's isEnglish in services/templates.ts)

// Common short words of English and of the other languages templates turn up in (Filipino, Spanish, French, German, Indonesian)
const ENGLISH = new Set('the of and to in is for on with as by this that are be from or an at it its which their these study'.split(' '));
const OTHER = new Set('ng sa ang mga na ay ito para nang kung hindi siya de la el que y los las del por con una para le les des et est du au und der die das ist nicht mit ein yang dan di untuk dengan ini dari'.split(' '));

/** False when the text is mostly in another script, or its common words are mostly from another language. */
export const isEnglish = (text: string): boolean => {
  let latin = 0;
  let other = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 0xc0 && code <= 0x24f)) latin++;
    // Greek, Cyrillic, Arabic, Indic, Thai, CJK, Hangul and other scripts; punctuation and symbol blocks are skipped
    else if ((code >= 0x370 && code < 0x2000) || (code >= 0x3000 && code < 0xfe00)) other++;
  }
  if (other > (latin + other) * 0.3) return false;
  let english = 0;
  let foreign = 0;
  for (const word of text.toLowerCase().split(/[^a-zà-ÿ]+/)) {
    if (ENGLISH.has(word)) english++;
    else if (OTHER.has(word)) foreign++;
  }
  return foreign < 5 || foreign <= english * 1.5;
};

// ---- Is it a template? (port of the website's templateCheck.ts)

// A heading counts when it starts with the research term, so "Findings, evidence and rules" in a manual is only one kind.
const KINDS: [string, RegExp][] = [
  ['abstract', /^abstract\b/],
  ['introduction', /^(introduction|background\b|rationale\b|statement of the problem|the problem\b|problem and (its )?(background|setting))/],
  ['objectives', /^((general |specific |research )?objectives?\b|objectives? of the study|research questions?\b|purpose of the study)/],
  ['literature', /^((review of )?(the )?related (literature|studies|works?)|review of (the )?(related )?literature|literature review|(theoretical|conceptual) framework)/],
  ['methodology', /\bmethodology\b|^((research )?methods?\b|methods? of (research|the study)|materials and methods|research (design|locale|instrument|procedure)|data (gathering|collection))/],
  ['results', /^(results?\b|findings\b|discussion\b|(presentation|analysis|interpretation)\b.*\b(data|results?|findings))/],
  ['conclusion', /^(summary\b.*\b(findings|conclusions?|recommendations?)|conclusions?\b|recommendations\b)/],
  ['references', /^(references|bibliography|works cited|literature cited)\b/],
  ['study-scope', /^(scope\b|significance of|delimitations?\b|limitations? of the study|definition of terms)/],
];
const MIN_KINDS = 3;
const MAX_HEADING_WORDS = 12;
const MAX_QUESTION_SHARE = 0.15;   // as in the backend's research-paper check

const withoutNumbering = (line: string) => line.toLowerCase().trim()
  .replace(/^["'\s]+|["',:\s]+$/g, '')
  .replace(/^chapter\s+(\d+|[ivxl]+|one|two|three|four|five|six)\b[\s.:\-–—]*/, '')
  .replace(/^(\d+(\.\d+)*[.)]?|[ivxl]+[.)])\s+/, '');

const isHeadingLike = (line: string) => line.trim().split(/\s+/).length <= MAX_HEADING_WORDS && !/[.?!]$/.test(line.trim());

/** `lines` are the document's headings and other short lines; `mostlyHeadings` demands that nearly every line be one
 * (a text-file template is nothing but headings). */
export function looksLikeTemplate(lines: string[], mostlyHeadings = false): boolean {
  const filled = lines.map(line => line.trim()).filter(Boolean);
  if (filled.filter(line => line.endsWith('?')).length > filled.length * MAX_QUESTION_SHARE) return false;   // a questionnaire
  const headings = filled.filter(isHeadingLike);
  if (mostlyHeadings && headings.length < filled.length * 0.7) return false;
  const found = new Set<string>();
  for (const heading of headings.map(withoutNumbering)) {
    const kind = KINDS.find(([, pattern]) => pattern.test(heading));
    if (kind) found.add(kind[0]);
  }
  return found.has('methodology') && found.size >= MIN_KINDS;
}

// ---- Headings of a template with no heading styles (port of the website's templateOutline.ts)

const NUMBER = '(\\d{1,2}|[IVX]{1,5}|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN)';
const CHAPTER_WORD = new RegExp(`^chapter\\s+${NUMBER}\\b[\\s.:\\-–—]*(.*)$`, 'i');
const NUMBER_FIRST = /^(\d{1,2}|[IVX]{1,5})[.)]?\s+(\S.*)$/;
// "Rationale of the Study ....... 12": a number set apart by a tab, a wide gap or dot leaders.
const PAGE_NUMBER = /(\t|\s{2,}|\.{3,}|…)[\s.…]*(\d{1,4}|[ivxl]{1,6}|[IVXL]{1,6})\s*$/;
// Column titles and the pages before and after the paper are not sections of it.
const NOT_A_SECTION = /^(chapters?|pages?|page (no|number)|chapter\s+page|table of contents|contents|title page|approval sheet|acknowledg\w*|dedication|list of .+|appendi(x|ces)\b.*|curriculum vitae|team composition)$/i;
// A bold line in capitals with one of these names stands on its own, beside the chapters.
const TOP_LEVEL = /^(summary|findings|conclusions?|recommendations|references|bibliography)$/i;
// Once the chapters have begun, these start the back matter: nothing after them is a heading of the paper.
const BACK_MATTER = /^(appendi(x|ces)\b.*|team composition|curriculum vitae|list of (tables|figures)|table of contents)$/i;
const UNFINISHED = /(,|\b(and|or|of|the|on|in|to|for|between|with|among|a|an))$/i;

const tidy = (line: string) => line.replace(/\s+/g, ' ').trim().replace(/[.…\s:]+$/, '');
const isCapitals = (line: string) => /[A-Z]/.test(line) && line === line.toUpperCase();
const isSentence = (line: string) => line.split(/\s+/).length > MAX_HEADING_WORDS || /[.?!]$/.test(line.trim());
const letters = (text: string) => text.match(/\p{L}/gu)?.length ?? 0;

/** True when most of a line's letters are in its bold part (a bold tab in front of plain words does not count). */
export const isBoldLine = (text: string, boldText: string) => letters(boldText) > 0 && letters(boldText) >= letters(text) * 0.6;

export interface OutlineLine { text: string; bold?: boolean }

/**
 * `lines` are the document's paragraphs and table rows, in order, with their tabs. In a chapter where some headings are
 * bold and others are not, only the bold ones are its sections; a chapter with no bold headings lists all of them.
 */
export function parseTemplateOutline(lines: (string | OutlineLine)[]): TemplateChapter[] {
  const given = lines.map(line => typeof line === 'string' ? { text: line, bold: false } : line)
    .map(line => ({ text: line.text.replace(/ /g, ' ').trim(), bold: !!line.bold })).filter(line => line.text);
  const filled = given.map(line => line.text);
  // A table of contents: its entries end in page numbers, and a line without one continues the entry above.
  const contents = filled.filter(line => PAGE_NUMBER.test(line)).length >= filled.length * 0.4;

  const entries: { text: string; chapter: boolean; bold: boolean }[] = [];
  let previousKept = false;
  for (const { text: line, bold } of given) {
    const paged = contents && PAGE_NUMBER.test(line);
    const body = paged ? line.replace(PAGE_NUMBER, '') : line;
    const text = tidy(body);
    if (BACK_MATTER.test(text) && entries.some(entry => entry.chapter)) break;
    if (!text || NOT_A_SECTION.test(text) || /^(\d+|[ivxl]+)$/i.test(text)) { previousKept = false; continue; }

    const named = CHAPTER_WORD.exec(text);
    const numbered = NUMBER_FIRST.exec(body.trim());
    if (named) { entries.push({ text: named[2] ? text : `Chapter ${named[1]}`, chapter: true, bold }); previousKept = true; continue; }
    if (numbered && isCapitals(tidy(numbered[2]))) { entries.push({ text: tidy(numbered[2]), chapter: true, bold }); previousKept = true; continue; }

    const previous = entries[entries.length - 1];
    // "Chapter I" with its title on the next line.
    if (previousKept && previous?.chapter && /^chapter \S+$/i.test(previous.text) && isCapitals(text)) { previous.text = `${previous.text}: ${text}`; continue; }
    // A heading broken over two or more lines.
    // It carries on when the line above stops mid-phrase, or when it starts in lower case; in a table of contents also when
    // it is a last stray word ("Engagement").
    const strayWord = contents && !/\s/.test(text) && !isCapitals(text);
    if (previousKept && previous && !paged && (UNFINISHED.test(previous.text) || /^[a-z]/.test(text) || strayWord)
      && (!previous.chapter || isCapitals(text))) { previous.text = `${previous.text} ${text}`; continue; }

    if (!contents && isSentence(line)) { previousKept = false; continue; }   // instructions written under a heading
    const topLevel = bold && isCapitals(text) && TOP_LEVEL.test(text) && entries.some(entry => entry.chapter);
    entries.push({ text, chapter: topLevel, bold });
    previousKept = true;
  }

  const groups: { title: string; sections: { text: string; bold: boolean }[] }[] = [];
  const hasChapters = entries.some(entry => entry.chapter);
  let begun = false;
  for (const entry of entries) {
    if (entry.chapter) { begun = true; groups.push({ title: entry.text, sections: [] }); continue; }
    if (hasChapters && !begun && /^abstract$/i.test(entry.text)) continue;   // front matter listed before Chapter 1
    if (!groups.length) groups.push({ title: 'Template headings', sections: [] });
    groups[groups.length - 1].sections.push(entry);
  }
  const chapters: TemplateChapter[] = groups.map((group, index) => {
    // Bold tells headings apart only where some of the chapter's headings have it and some do not.
    const bold = group.sections.filter(section => section.bold);
    const listed = bold.length >= 2 && bold.length < group.sections.length ? bold : group.sections;
    return { id: `c${index + 1}`, title: group.title, sections: listed.map(section => section.text) };
  });
  return chapters.some(chapter => chapter.sections.length) ? chapters : [];
}

// ---- The headings the website sends (port of its buildTemplateToc)

/** The headings a paper must have, or undefined when the template says too little to use. */
export function buildTemplateToc(chapters: TemplateChapter[]): string[] | undefined {
  // A template of chapter titles alone still says what the paper must contain; one or two stray titles do not.
  if (!chapters.some(chapter => chapter.sections.length) && chapters.length < 3) return undefined;
  // A chapter with no sections under it is a heading of the paper itself.
  const headings = chapters.flatMap(chapter => chapter.sections.length ? chapter.sections : [chapter.title]);
  return headings.some(heading => /^references|bibliography/i.test(heading))
    ? headings
    : [...headings, 'References'];
}

// ---- Reading the file

// Element positions in the XML. Plain string searches, as regexes hang on this much XML in Hermes.
/** Where the next `<tag` opening tag is at or after `from`; `<w:pPr` and `<w:tbl`-like names do not count. */
const openAt = (xml: string, tag: string, from: number): number => {
  for (let at = xml.indexOf(tag, from); at !== -1; at = xml.indexOf(tag, at + tag.length)) {
    const next = xml[at + tag.length];
    if (next === ' ' || next === '>' || next === '/') return at;
  }
  return -1;
};

/** Where the element that opens at `start` ends (after its closing tag, or after a self-closing opening tag). */
const elementEnd = (xml: string, start: number, close: string): number => {
  const gt = xml.indexOf('>', start);
  if (gt === -1) return -1;
  if (xml[gt - 1] === '/') return gt + 1;
  const end = xml.indexOf(close, gt);
  return end === -1 ? -1 : end + close.length;
};

/** Where the table that opens at `start` ends; tables nest inside the cells of others. */
const tableEnd = (xml: string, start: number): number => {
  let depth = 0;
  for (let at = start; ;) {
    const open = openAt(xml, '<w:tbl', at);
    const close = xml.indexOf('</w:tbl>', at);
    if (close === -1) return -1;
    if (open !== -1 && open < close) { depth++; at = open + 6; continue; }
    depth--;
    at = close + 8;
    if (depth === 0) return at;
  }
};

/** Each element of one name in the XML, in order. */
const each = (xml: string, tag: string, close: string): string[] => {
  const out: string[] = [];
  for (let at = 0; ;) {
    const start = openAt(xml, tag, at);
    if (start === -1) break;
    const end = elementEnd(xml, start, close);
    if (end === -1) break;
    out.push(xml.slice(start, end));
    at = end;
  }
  return out;
};

/** The document's body, without the XML around it. */
const bodyOf = (xml: string) => {
  const start = xml.indexOf('<w:body');
  const end = xml.lastIndexOf('</w:body>');
  return start === -1 || end === -1 ? xml : xml.slice(xml.indexOf('>', start) + 1, end);
};

/** The body's top-level paragraphs and tables, in order. */
const blocksOf = (body: string): { table: boolean; xml: string }[] => {
  const out: { table: boolean; xml: string }[] = [];
  let at = 0;
  let table = openAt(body, '<w:tbl', 0);
  for (;;) {
    const para = openAt(body, '<w:p', at);
    if (table !== -1 && table < at) table = openAt(body, '<w:tbl', at);
    if (table === -1 && para === -1) break;
    if (table !== -1 && (para === -1 || table < para)) {
      const end = tableEnd(body, table);
      if (end === -1) break;
      out.push({ table: true, xml: body.slice(table, end) });
      at = end;
    } else {
      const end = elementEnd(body, para, '</w:p>');
      if (end === -1) break;
      out.push({ table: false, xml: body.slice(para, end) });
      at = end;
    }
  }
  return out;
};

// Tabs stay tabs (a typed contents page is read by them), and line breaks read as spaces.
const TAB_RUN = '<w:t>\t</w:t>';
const SPACE_RUN = '<w:t> </w:t>';
const prepare = (xml: string) => xml.split('<w:tab/>').join(TAB_RUN).split('<w:br/>').join(SPACE_RUN);
const textOf = (xml: string) => paragraphText(prepare(xml));

interface Run { text: string; bold: boolean }
/** The runs of a paragraph or row: each piece of text with whether its run is bold. */
const runsOf = (xml: string): Run[] => xml.split(/<w:r[ >]/).slice(1).map(run => {
  const end = run.indexOf('</w:rPr>');
  return { text: paragraphText(run), bold: end !== -1 && flag(run.slice(0, end), '<w:b') };
});
const boldTextOf = (xml: string) => runsOf(xml).filter(run => run.bold).map(run => run.text).join('');

/** Word's heading level of a style: 1 to 6 for "heading 1" to "heading 6", 1 for Title, 0 for any other style. */
const headingLevel = (style: string) => /^title$/i.test(style) ? 1 : Number(/^heading ([1-6])$/i.exec(style)?.[1] ?? 0);

/** Style names by style id, from word/styles.xml. */
const styleNames = (xml: string) => {
  const names = new Map<string, string>();
  for (const match of xml.matchAll(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/g)) {
    const id = /<w:style\b[^>]*\bw:styleId=["']([^"']+)/.exec(match[0])?.[1];
    const name = /<w:name\b[^>]*\bw:val=["']([^"']+)/.exec(match[0])?.[1];
    if (id && name) names.set(id, name);
  }
  return names;
};

const styleOf = (paragraph: string, names: Map<string, string>) => {
  const id = /<w:pStyle\b[^>]*\bw:val=["']([^"']+)/.exec(paragraph)?.[1];
  return id ? names.get(id) ?? '' : '';
};

const trimmed = (text: string) => text.replace(/^["'\s]+|["',\s]+$/g, '').trim();

/** True when a section of the document is laid out in two or more columns (<w:cols w:num="2">). */
const hasColumns = (xml: string) => {
  for (let at = xml.indexOf('<w:cols'); at !== -1; at = xml.indexOf('<w:cols', at + 7)) {
    const tag = xml.slice(at, xml.indexOf('>', at) + 1);
    if (Number(/\bw:num="(\d+)"/.exec(tag)?.[1]) >= 2) return true;
  }
  return false;
};

interface TopBlock { table: boolean; level: number; text: string; lines: OutlineLine[] }

/** The chapters and lines of a .docx template: first by heading styles, then by the outline of its paragraphs and table rows. */
export function parseDocxTemplate(bytes: Uint8Array): ParsedTemplate {
  const files = unzipSync(bytes, { filter: f => f.name === 'word/document.xml' || f.name === 'word/styles.xml' });
  if (!files['word/document.xml']) throw new Error('Not a Word document.');
  const body = bodyOf(strFromU8(files['word/document.xml'], true));
  const names = files['word/styles.xml'] ? styleNames(strFromU8(files['word/styles.xml'], true)) : new Map<string, string>();

  const lines = each(body, '<w:p', '</w:p>').map(paragraph => textOf(paragraph).trim()).filter(Boolean);
  const blocks: TopBlock[] = blocksOf(body).map(({ table, xml }) => {
    if (table) {
      const rows = each(xml, '<w:tr', '</w:tr>').map(row => {
        const text = each(row, '<w:tc', '</w:tc>').map(cell => textOf(cell).trim()).join('\t');
        return { text, bold: isBoldLine(text, boldTextOf(prepare(row))) };
      });
      return { table, level: 0, text: '', lines: rows };
    }
    const level = headingLevel(styleOf(xml, names));
    const text = textOf(xml).trim();
    const bold = level > 0 || isBoldLine(text, boldTextOf(prepare(xml)));
    return { table, level, text, lines: [{ text, bold }] };
  });

  // First pass: the headings by their styles, "CHAPTER" or "1. " paragraphs, and Heading 2 and 3 inside a chapter.
  const chapters: TemplateChapter[] = [];
  for (const block of blocks) {
    if (block.table || !block.text) continue;
    if (block.level === 1 || (!block.level && (/^chapter/i.test(block.text) || /^\d+\.\s/.test(block.text)))) {
      chapters.push({ id: `c${chapters.length + 1}`, title: trimmed(block.text) || block.text, sections: [] });
    } else if ((block.level === 2 || block.level === 3) && chapters.length) {
      const section = trimmed(block.text);
      if (section) chapters[chapters.length - 1].sections.push(section);
    }
  }
  const twoColumn = hasColumns(body);
  if (chapters.some(chapter => chapter.sections.length)) return { chapters, lines, twoColumn };

  // Second pass, when no heading style gave a section: an outline or table of contents typed as plain lines or a table.
  const outline = parseTemplateOutline(blocks.flatMap(block => block.lines));
  return { chapters: outline.length ? outline : chapters, lines, twoColumn };
}

/** The chapters and lines of a text template: every non-empty line is a heading. */
export function parseTextTemplate(text: string): ParsedTemplate {
  const headings = text.replace(/\r\n?/g, '\n').split('\n').map(line => line.trim()).filter(Boolean);
  return { chapters: headings.length > 0 ? [{ id: 'c1', title: 'Template headings', sections: headings }] : [], lines: headings };
}

const UNSUPPORTED_MESSAGE = 'Unsupported template file. Please upload a Word document (.docx) or a text file (.txt).';
const NO_HEADINGS_MESSAGE = 'No headings found in the template. No template will be sent.';
const PARSE_FAILED_MESSAGE = 'Could not parse the template file. No template will be sent.';

/** Reads a picked template (.docx or .txt) and says why it cannot be used. An old .doc cannot be read here. */
export async function readTemplateFile(file: { name: string; uri: string }): Promise<TemplateFileRead> {
  const failed = (error: string): TemplateFileRead => ({ chapters: [], lines: [], error });
  const isText = /\.txt$/i.test(file.name);
  if (!isText && !/\.docx?$/i.test(file.name)) return failed(UNSUPPORTED_MESSAGE);
  let parsed: ParsedTemplate;
  try {
    const bytes = base64ToBytes(await readBase64(file.uri));
    parsed = isText ? parseTextTemplate(strFromU8(bytes)) : parseDocxTemplate(bytes);
  } catch {
    return failed(PARSE_FAILED_MESSAGE);
  }
  if (!looksLikeTemplate(parsed.lines, isText)) return failed(NOT_A_TEMPLATE_MESSAGE);
  if (parsed.chapters.length === 0) return failed(NO_HEADINGS_MESSAGE);
  const refused = unusableMessage(parsed);
  if (refused) return failed(refused);
  return { chapters: parsed.chapters, lines: parsed.lines };
}

/** The reason a template cannot be used for its layout or language, or undefined when it can. */
const unusableMessage = (parsed: ParsedTemplate): string | undefined => {
  if (parsed.twoColumn) return TWO_COLUMN_MESSAGE;
  return isEnglish(parsed.lines.join('\n')) ? undefined : NOT_ENGLISH_MESSAGE;
};

/** A Word template already in memory (a Google Doc download): the same checks as readTemplateFile. Throws if the bytes are not a Word file. */
export function readDocxTemplate(bytes: Uint8Array): TemplateFileRead {
  const parsed = parseDocxTemplate(bytes);
  if (!looksLikeTemplate(parsed.lines)) return { chapters: [], lines: [], error: NOT_A_TEMPLATE_MESSAGE };
  if (parsed.chapters.length === 0) return { chapters: [], lines: [], error: NO_HEADINGS_MESSAGE };
  const refused = unusableMessage(parsed);
  if (refused) return { chapters: [], lines: [], error: refused };
  return { chapters: parsed.chapters, lines: parsed.lines };
}
