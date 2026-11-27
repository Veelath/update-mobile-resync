import { describe, expect, it } from '@jest/globals';
import { quotesTable, sectionHasTable, sectionTextWithoutTables, tableTexts } from '../src/services/tableContent';

const withTable = {
  text: 'Intro text.\nName | Score\nAnna Cruz | 90 percent',
  blocks: [{ type: 'paragraph', text: 'Intro text.' }, { type: 'table', rows: [['Name', 'Score'], ['Anna Cruz', '90 percent']] }],
};
const plain = { text: 'Only prose here.', blocks: [{ type: 'paragraph', text: 'Only prose here.' }] };

describe('table content', () => {
  it('detects a section with a table block and not plain prose', () => {
    expect(sectionHasTable(withTable)).toBe(true);
    expect(sectionHasTable(plain)).toBe(false);
  });

  it('falls back to pipe rows for sections saved without blocks', () => {
    expect(sectionHasTable({ text: 'a | b\nc | d\nsome prose' })).toBe(true);
    expect(sectionHasTable({ text: 'one | two' })).toBe(false);
  });

  it('keeps a section\'s paragraphs and drops only its table', () => {
    const section = {
      text: 'First paragraph.\nSecond paragraph.\nName | Score\nAnna Cruz | 90 percent',
      blocks: [
        { type: 'paragraph', text: 'First paragraph.' },
        { type: 'table', rows: [['Name', 'Score'], ['Anna Cruz', '90 percent']] },
        { type: 'paragraph', text: 'Second paragraph.' },
      ],
    };
    expect(sectionTextWithoutTables(section)).toBe('First paragraph.\nSecond paragraph.');
  });

  it('drops only runs of pipe rows from older sections without blocks', () => {
    expect(sectionTextWithoutTables({ text: 'Intro.\na | b\nc | d\nAfter.\nsolo | line' })).toBe('Intro.\nAfter.\nsolo | line');
  });

  it('recognises a finding that quotes a table row and ignores prose', () => {
    const cells = tableTexts([withTable, plain]);
    expect(quotesTable('Anna Cruz 90 percent', cells)).toBe(true);
    expect(quotesTable('Only prose here.', cells)).toBe(false);
    expect(quotesTable('', cells)).toBe(false);
  });
});

describe('locked report findings', () => {
  it('leaves out a table-quoting finding before taking the free first two', () => {
    const { visibleRecommendations } = require('../src/data/report');
    const result = {
      access: { unlocked: false },
      manuscript_sections: [{ name: 'Methods', text: '', blocks: [{ type: 'table', rows: [['Fourth year students', '25 respondents']] }] }],
      recommendations: [
        { original_sentence: 'Fourth year students 25 respondents', recommended_revision: 'Fix the table.' },
        { original_sentence: 'The study used a survey.', recommended_revision: 'Name the survey.' },
        { original_sentence: 'The results were positive.', recommended_revision: 'Give the numbers.' },
      ],
    };
    expect(visibleRecommendations(result).map((r: { original_sentence: string }) => r.original_sentence))
      .toEqual(['The study used a survey.', 'The results were positive.']);
  });
});
