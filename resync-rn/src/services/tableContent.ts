// Ported from the website's src/lib/tableContent.ts. The report leaves tables out of the manuscript and findings that quote them.

type Section = { text?: string | null; blocks?: unknown };
type TableBlock = { type: 'table'; rows: string[][] };

const normalize = (value: string) => value.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();

/** The table blocks of a section saved with Word blocks, or null for older sections that only have text. */
const tableBlocks = (section: Section): TableBlock[] | null => {
  if (!Array.isArray(section.blocks)) {
    return null;
  }
  return section.blocks.filter((value): value is TableBlock => !!value && typeof value === 'object' && (value as { type?: unknown }).type === 'table' && Array.isArray((value as { rows?: unknown }).rows))
    .map((block) => ({ type: 'table', rows: block.rows.map((row) => (Array.isArray(row) ? row : []).map((cell) => String(cell ?? ''))) }));
};

/** Lines of 2+ cells written as "a | b | c", kept by sections saved before the Word blocks existed. */
const tableLines = (text: string) => text.split(/\r?\n/).filter((line) => line.split(' | ').length > 1);

/** The section's text with its tables removed and every other line kept. Word blocks keep only their paragraphs; older text drops runs of 2+ pipe rows. */
export function sectionTextWithoutTables(section: Section): string {
  const blocks = Array.isArray(section.blocks) ? section.blocks : null;
  if (blocks) {
    return blocks
      .filter((value): value is { type: 'paragraph'; text: string } => !!value && typeof value === 'object' && (value as { type?: unknown }).type === 'paragraph' && typeof (value as { text?: unknown }).text === 'string')
      .map((block) => block.text)
      .join('\n');
  }
  const lines = (section.text ?? '').split(/\r?\n/);
  const kept: string[] = [];
  for (let i = 0; i < lines.length;) {
    let end = i;
    while (end < lines.length && lines[end].split(' | ').length > 1) end++;
    if (end - i >= 2) {
      i = end;
      continue;
    }
    kept.push(lines[i]);
    i++;
  }
  return kept.join('\n');
}

/** True when the section has a table. Kept for callers that need to know; the report no longer drops sections. */
export function sectionHasTable(section: Section): boolean {
  const blocks = tableBlocks(section);
  if (blocks) {
    return blocks.length > 0;
  }
  return tableLines(section.text ?? '').length >= 2;
}

/** Every table cell and row of the manuscript, normalised, so a finding that quotes a table can be recognised. */
export function tableTexts(sections: Section[]): string[] {
  const found: string[] = [];
  for (const section of sections) {
    const blocks = tableBlocks(section);
    if (blocks) {
      for (const block of blocks) {
        for (const row of block.rows) {
          found.push(row.join(' '));
          found.push(...row);
        }
      }
    } else if (tableLines(section.text ?? '').length >= 2) {
      for (const line of tableLines(section.text ?? '')) { found.push(line.split(' | ').join(' ')); found.push(...line.split(' | ')); }
    }
  }
  return found.map(normalize).filter((cell) => cell.length >= 8);
}

/** A sentence belongs to a table when it is, or contains, a table row or cell. */
/** A cell this long is a sentence of its own: a prose sentence that contains it is quoting the table. A shorter cell
 *  ("manuscript", "Web-based") is an ordinary phrase that prose uses too (website 88cd22a). */
const LONG_CELL_WORDS = 6;

/** A sentence belongs to a table when it IS a cell or row, lies inside a cell, or contains a long cell. Before 2026-12-02 any
 *  sentence that merely contained a cell of 8+ characters counted, so prose findings were hidden once the full text arrived. */
export function quotesTable(sentence: string | null | undefined, cells: string[]): boolean {
  const text = normalize(sentence ?? '');
  return !!text && cells.some((cell) => text === cell || (text.length >= 8 && cell.includes(text))
    || (cell.split(' ').length >= LONG_CELL_WORDS && text.includes(cell)));
}
