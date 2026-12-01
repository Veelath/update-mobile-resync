import { describe, expect, it, jest } from '@jest/globals';
import { strToU8, zipSync } from 'fflate';
import * as wordDoc from '../src/services/wordDoc';
import {
  buildTemplateToc, isBoldLine, isEnglish, looksLikeTemplate, NOT_A_TEMPLATE_MESSAGE, NOT_ENGLISH_MESSAGE, parseDocxTemplate,
  parseTemplateOutline, parseTextTemplate, readDocxTemplate, readTemplateFile, TWO_COLUMN_MESSAGE,
} from '../src/services/templateRead';

// ---- Building small .docx files

const STYLES = '<w:styles>'
  + '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>'
  + '</w:styles>';
const docx = (body: string) => zipSync({
  'word/document.xml': strToU8(`<w:document><w:body>${body}</w:body></w:document>`),
  'word/styles.xml': strToU8(STYLES),
});
const TAB = '<w:r><w:tab/></w:r>';
const run = (text: string, bold = false) => `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const runWith = (rPr: string, text: string) => `<w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
const para = (...runs: string[]) => `<w:p>${runs.join('')}</w:p>`;
const styled = (style: string, text: string) => `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${run(text)}</w:p>`;
const table = (...rows: string[]) => `<w:tbl><w:tblPr/>${rows.join('')}</w:tbl>`;
const row = (...cells: string[]) => `<w:tr>${cells.map(cell => `<w:tc>${para(run(cell))}</w:tc>`).join('')}</w:tr>`;

// readBase64 reads the picked file; the spy hands back the bytes of the file the test names.
const readBase64 = jest.spyOn(wordDoc, 'readBase64');

/** Hands readTemplateFile the bytes of a file, as the phone reads a picked one. */
const pick = (name: string, bytes: Uint8Array) => {
  readBase64.mockResolvedValueOnce(Buffer.from(bytes).toString('base64'));
  return { name, uri: `content://picked/${name}` };
};

// ---- Ported from the website's templateCheck.test.ts

describe('looksLikeTemplate', () => {
  it('a school template with chapter headings is accepted, however it is numbered', () => {
    expect(looksLikeTemplate(['CHAPTER 1: INTRODUCTION', 'Background of the Study', 'Statement of the Problem',
      'CHAPTER II', 'Review of Related Literature', 'Chapter III - Methodology', 'Research Design', 'References'])).toBe(true);
    expect(looksLikeTemplate(['1. Introduction', '2. Methods', '3. Results and Discussion', '4. Conclusion'], true)).toBe(true);
    // Instructions under the headings do not count against a Word template.
    expect(looksLikeTemplate(['Introduction', 'Write two to three pages that describe the setting of your study and why it matters to you.',
      'Methodology', 'Describe your design.', 'Summary, Conclusions and Recommendations'])).toBe(true);
  });

  it('a manual, a study guide, a résumé and a questionnaire are not templates', () => {
    expect(looksLikeTemplate(['Capstone Defense Study Guide', 'System Architecture', 'How recommendations are produced',
      'Findings, evidence and verification rules', 'Honest limitations', 'Likely panel questions'])).toBe(false);
    expect(looksLikeTemplate(['Education', 'Skills', 'Work Experience', 'References'])).toBe(false);
    expect(looksLikeTemplate(['Objectives', 'Methodology', 'Results', 'How was the data gathered?', 'Which design fits?'])).toBe(false);
    expect(looksLikeTemplate(['1. What is your role in research evaluation?', '2. How long have you reviewed papers?'])).toBe(false);
    expect(looksLikeTemplate(['5. Recommendation is RAID 10', 'RAID Configuration Analysis', 'Backup Schedule'])).toBe(false);
  });

  it('headings without a methodology, or too few of them, are not enough', () => {
    expect(looksLikeTemplate(['Introduction', 'Results', 'Conclusion', 'References'])).toBe(false);
    expect(looksLikeTemplate(['Introduction', 'Methodology'])).toBe(false);
    expect(looksLikeTemplate([])).toBe(false);
  });

  it('a text file that is mostly sentences is not a template', () => {
    const story = ['Introduction', 'Methodology', 'Results', 'The dog ran home.', 'It was raining hard that night.',
      'Nobody saw it leave.', 'We looked for it everywhere.', 'It came back in the morning.', 'Everyone was glad.', 'The end.', 'Really, that was all.'];
    expect(looksLikeTemplate(story, true)).toBe(false);
  });
});

// ---- Ported from the website's templateOutline.test.ts

describe('parseTemplateOutline', () => {
  it('a table of contents typed with tabs and page numbers gives its chapters and sections', () => {
    const chapters = parseTemplateOutline([
      'CHAPTER',
      '1    \tTHE PROBLEM AND ITS SCOPE       \t   \t1',
      '                           \tINTRODUCTION                          \t   \t1',
      '                                     \tRationale of the Study           \t   \t1',
      'Statement of the Problem       \t      \t     \t       45',
      'RESEARCH METHODOLOGY \t                 \t  \t52',
      'Research Design                     \t      \t \t \t      52',
      '2    \tPRESENTATION, ANALYSIS, AND    \t                 \t      67',
      'INTERPRETATION OF DATA',
      '      \tResult of the Test of Hypothesis on the                  \t      93',
      'Significant Relationship between the',
      'Respondents’ Profile and The Level of',
      'Students’ Learning Engagement',
      ' ',
      '3    \tSUMMARY, FINDINGS, CONCLUSIONS AND     \t101',
      'RECOMMENDATIONS',
      '      \tProposed Action Plan                                           \t\t109',
    ]);
    expect(chapters.map(chapter => chapter.title)).toEqual(['THE PROBLEM AND ITS SCOPE',
      'PRESENTATION, ANALYSIS, AND INTERPRETATION OF DATA', 'SUMMARY, FINDINGS, CONCLUSIONS AND RECOMMENDATIONS']);
    expect(chapters[0].sections).toEqual(['INTRODUCTION', 'Rationale of the Study', 'Statement of the Problem', 'RESEARCH METHODOLOGY', 'Research Design']);
    expect(chapters[1].sections).toEqual(['Result of the Test of Hypothesis on the Significant Relationship between the Respondents’ Profile and The Level of Students’ Learning Engagement']);
    expect(chapters[2].sections).toEqual(['Proposed Action Plan']);
  });

  it('a table of contents in a table, with chapter titles in their own cell', () => {
    const chapters = parseTemplateOutline(['TABLE OF CONTENTS\t', 'ACKNOWLEDGEMENT\tI', 'DEDICATION\tII',
      'CHAPTER I\tINTRODUCTION\t1', 'Rationale of the Study\t1', 'Objectives of the Study\t3',
      'CHAPTER III\tRESEARCH METHODOLOGY\t23', 'Software Engineering Methodology\t23', 'Unit Testing', 'Integration Testing']);
    expect(chapters.map(chapter => chapter.title)).toEqual(['CHAPTER I INTRODUCTION', 'CHAPTER III RESEARCH METHODOLOGY']);
    expect(chapters[0].sections).toEqual(['Rationale of the Study', 'Objectives of the Study']);
    // Entries without a page number stay separate headings.
    expect(chapters[1].sections).toEqual(['Software Engineering Methodology', 'Unit Testing', 'Integration Testing']);
  });

  it('a plain outline without page numbers leaves instructions out', () => {
    const chapters = parseTemplateOutline(['Chapter 1', 'INTRODUCTION', 'Background of the Study',
      'Write two pages about the setting of your study.', 'Chapter 2: Methodology', 'Research Design', 'Phase 2']);
    expect(chapters.map(chapter => chapter.title)).toEqual(['Chapter 1: INTRODUCTION', 'Chapter 2: Methodology']);
    expect(chapters[0].sections).toEqual(['Background of the Study']);
    expect(chapters[1].sections).toEqual(['Research Design', 'Phase 2']);
  });

  it('in a chapter with bold and plain headings only the bold ones are sections', () => {
    const bold = (text: string) => ({ text, bold: true });
    const chapters = parseTemplateOutline([bold('CHAPTER'), bold('1    \tTHE PROBLEM AND ITS SCOPE\t1'), bold('INTRODUCTION\t1'),
      'Rationale of the Study\t1', bold('RESEARCH METHODOLOGY\t52'), 'Research Design\t52',
      bold('2    \tPRESENTATION OF DATA\t67'), 'Profile of the Respondents\t68']);
    expect(chapters.map(chapter => [chapter.title, chapter.sections])).toEqual([
      ['THE PROBLEM AND ITS SCOPE', ['INTRODUCTION', 'RESEARCH METHODOLOGY']], ['PRESENTATION OF DATA', ['Profile of the Respondents']]]);
  });

  it('a template that is all bold, or has no bold, keeps every section', () => {
    for (const bold of [true, false]) {
      const chapters = parseTemplateOutline(['Chapter 1: Introduction', 'Background of the Study', 'Objectives'].map(text => ({ text, bold })));
      expect(chapters[0].sections).toEqual(['Background of the Study', 'Objectives']);
    }
  });

  it('a line is bold only when its words are', () => {
    expect(isBoldLine('RESEARCH METHODOLOGY \t 52', 'RESEARCH METHODOLOGY \t ')).toBe(true);
    expect(isBoldLine('   \tRationale of the Study\t1', '   \t')).toBe(false);
  });

  it('bold chapter lines keep their plain sections; bold back-matter headings stand alone; appendices end it', () => {
    const bold = (text: string) => ({ text, bold: true });
    const chapters = parseTemplateOutline([bold('TABLE OF CONTENTS'), 'Page No.', bold('ABSTRACT \ti'), bold('LIST OF TABLES\tv'),
      bold('CHAPTER I           INTRODUCTION\t1'), '        Rationale of the Study\t1', 'Definition of Terms\t7',
      bold('CHAPTER III       RESEARCH METHODOLOGY\t21'), 'Software Engineering Methodology\t21', 'Project Road Map\t189',
      bold('FINDINGS\t190'), bold('CONCLUSION\t192'), bold('REFERENCES\t195'), bold('APPENDICES\t198'),
      'APPENDIX A - Consultation Logs\t198', bold('LIST OF TABLES'), '1\tComparative Matrix\t15']);
    expect(chapters.map(chapter => [chapter.title, chapter.sections])).toEqual([
      ['CHAPTER I INTRODUCTION', ['Rationale of the Study', 'Definition of Terms']],
      ['CHAPTER III RESEARCH METHODOLOGY', ['Software Engineering Methodology', 'Project Road Map']],
      ['FINDINGS', []], ['CONCLUSION', []], ['REFERENCES', []]]);
  });

  it('nothing to list gives nothing', () => {
    expect(parseTemplateOutline([])).toEqual([]);
    expect(parseTemplateOutline(['CHAPTER', 'PAGE'])).toEqual([]);
  });
});

// ---- The phone's own reading of .docx files

describe('parseDocxTemplate', () => {
  it('a heading-style template: Heading 1 chapters and Heading 2 or 3 sections', () => {
    const { chapters, lines } = parseDocxTemplate(docx([
      styled('Heading2', 'Ignored before the first chapter'),
      styled('Heading1', 'CHAPTER 1: INTRODUCTION'), styled('Heading2', 'Background of the Study'), styled('Heading3', 'Statement of the Problem'),
      styled('Heading1', 'CHAPTER 2: METHODOLOGY'), styled('Heading2', '"Research Design,"'),
      styled('Heading1', 'CHAPTER 3: RESULTS'), styled('Heading2', 'Findings'), styled('Heading4', 'Too deep'),
    ].join('')));
    expect(chapters).toEqual([
      { id: 'c1', title: 'CHAPTER 1: INTRODUCTION', sections: ['Background of the Study', 'Statement of the Problem'] },
      { id: 'c2', title: 'CHAPTER 2: METHODOLOGY', sections: ['Research Design'] },
      { id: 'c3', title: 'CHAPTER 3: RESULTS', sections: ['Findings'] },
    ]);
    expect(lines[0]).toBe('Ignored before the first chapter');
    expect(lines).toContain('Too deep');
    expect(buildTemplateToc(chapters)).toEqual(['Background of the Study', 'Statement of the Problem', 'Research Design', 'Findings', 'References']);
  });

  it('a typed table of contents with tabs and page numbers and no heading styles', () => {
    const { chapters } = parseDocxTemplate(docx([
      para(run('TABLE OF CONTENTS')),
      para(run('CHAPTER I'), TAB, run('INTRODUCTION'), TAB, run('1')),
      para(TAB, run('Rationale of the Study'), TAB, run('1')),
      para(TAB, run('Objectives of the Study'), TAB, run('3')),
      para(run('CHAPTER II'), TAB, run('METHODOLOGY'), TAB, run('8')),
      para(TAB, run('Research Design'), TAB, run('8')),
      para(TAB, run('Sampling'), TAB, run('9')),
    ].join('')));
    expect(chapters.map(chapter => chapter.title)).toEqual(['CHAPTER I INTRODUCTION', 'CHAPTER II METHODOLOGY']);
    expect(chapters[0].sections).toEqual(['Rationale of the Study', 'Objectives of the Study']);
    expect(chapters[1].sections).toEqual(['Research Design', 'Sampling']);
  });

  it('a contents page made as a table, with the title and the page in separate cells', () => {
    const { chapters } = parseDocxTemplate(docx(table(
      row('CHAPTER I INTRODUCTION', '1'),
      row('Rationale of the Study', '1'),
      row('Objectives of the Study', '3'),
      row('CHAPTER II REVIEW OF RELATED LITERATURE', '8'),
      row('Related Studies', '8'),
      row('CHAPTER III METHODOLOGY', '20'),
      row('Research Design', '20'),
    )));
    expect(chapters.map(chapter => chapter.title)).toEqual(['CHAPTER I INTRODUCTION', 'CHAPTER II REVIEW OF RELATED LITERATURE', 'CHAPTER III METHODOLOGY']);
    expect(chapters[0].sections).toEqual(['Rationale of the Study', 'Objectives of the Study']);
    expect(chapters[2].sections).toEqual(['Research Design']);
  });

  it('a chapter with some bold and some plain lines: only the bold ones are sections', () => {
    const { chapters } = parseDocxTemplate(docx([
      para(run('CHAPTER 1: THE PROBLEM', true), TAB, run('1')),
      para(run('INTRODUCTION', true), TAB, run('1')),
      para(TAB, run('Rationale of the Study'), TAB, run('1')),
      para(run('RESEARCH METHODOLOGY', true), TAB, run('52')),
      para(TAB, run('Research Design'), TAB, run('52')),
    ].join('')));
    expect(chapters).toEqual([{ id: 'c1', title: 'CHAPTER 1: THE PROBLEM', sections: ['INTRODUCTION', 'RESEARCH METHODOLOGY'] }]);
  });

  it('bold switched off with w:val="0" is not bold', () => {
    const { chapters } = parseDocxTemplate(docx([
      para(run('CHAPTER I INTRODUCTION', true), TAB, run('1')),
      para(run('INTRODUCTION', true), TAB, run('1')),
      para(run('RESEARCH METHODOLOGY', true), TAB, run('5')),
      para(runWith('<w:b w:val="0"/>', 'Research Design'), TAB, run('5')),
    ].join('')));
    expect(chapters).toEqual([{ id: 'c1', title: 'CHAPTER I INTRODUCTION', sections: ['INTRODUCTION', 'RESEARCH METHODOLOGY'] }]);
  });

  it('a Title-styled paragraph is a chapter, as Heading 1 is', () => {
    const { chapters } = parseDocxTemplate(docx(
      `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>${run('Chapter One')}</w:p>` + styled('Heading2', 'Scope'),
    ));
    expect(chapters).toEqual([{ id: 'c1', title: 'Chapter One', sections: ['Scope'] }]);
  });

  it('rejects a file that is not a zip', () => {
    expect(() => parseDocxTemplate(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow();
  });
});

// ---- Text templates and the file reader

const TEMPLATE_HEADINGS = [
  styled('Heading1', 'CHAPTER 1: INTRODUCTION'), styled('Heading2', 'Background of the Study'),
  styled('Heading1', 'CHAPTER 2: METHODOLOGY'), styled('Heading2', 'Research Design'),
  styled('Heading1', 'CHAPTER 3: RESULTS'),
].join('');
const TWO_COLUMNS = '<w:sectPr><w:cols w:num="2" w:space="720"/></w:sectPr>';

describe('two-column and language checks', () => {
  it('notices a two-column layout', () => {
    expect(parseDocxTemplate(docx(TEMPLATE_HEADINGS + '<w:sectPr><w:cols w:space="720"/></w:sectPr>')).twoColumn).toBe(false);
    expect(parseDocxTemplate(docx(TEMPLATE_HEADINGS + TWO_COLUMNS)).twoColumn).toBe(true);
  });

  it('a two-column template is refused, a Word one through readDocxTemplate too', async () => {
    expect(readDocxTemplate(docx(TEMPLATE_HEADINGS + TWO_COLUMNS)).error).toBe(TWO_COLUMN_MESSAGE);
    const read = await readTemplateFile(pick('two.docx', docx(TEMPLATE_HEADINGS + TWO_COLUMNS)));
    expect(read).toEqual({ chapters: [], lines: [], error: TWO_COLUMN_MESSAGE });
  });

  it('a single-column Word template is read by readDocxTemplate', () => {
    expect(readDocxTemplate(docx(TEMPLATE_HEADINGS)).error).toBeUndefined();
  });

  it('a template mostly in another language is refused', async () => {
    const filipino = 'Introduction\nMethodology\nResults\nReferences\nang mga na ay ito para nang kung hindi siya sa\n';
    const read = await readTemplateFile(pick('filipino.txt', strToU8(filipino)));
    expect(read).toEqual({ chapters: [], lines: [], error: NOT_ENGLISH_MESSAGE });
  });

  it('accepts English templates, including heading-only ones', () => {
    expect(isEnglish('CHAPTER I INTRODUCTION\nRationale of the Study\nScope and Limitations of the Study')).toBe(true);
    expect(isEnglish('Introduction\nMethods\nResults')).toBe(true);
  });

  it('rejects Filipino and Spanish text', () => {
    expect(isEnglish('Ang layunin ng pag-aaral na ito ay upang malaman kung paano ang mga mag-aaral sa paaralan ay natututo ng mga aralin para sa kanilang kinabukasan.')).toBe(false);
    expect(isEnglish('El objetivo de la investigación es analizar los resultados de los estudiantes en la escuela y la relación con el rendimiento de las clases.')).toBe(false);
  });

  it('rejects text in another script', () => {
    expect(isEnglish('第一章 绪论\n研究背景\n研究目的与意义')).toBe(false);
  });
});

describe('parseTextTemplate', () => {
  it('every non-empty line is a heading of one chapter', () => {
    const { chapters, lines } = parseTextTemplate('Introduction\r\n\r\n  Methodology \nResults\n');
    expect(lines).toEqual(['Introduction', 'Methodology', 'Results']);
    expect(chapters).toEqual([{ id: 'c1', title: 'Template headings', sections: ['Introduction', 'Methodology', 'Results'] }]);
    expect(parseTextTemplate('\n \n')).toEqual({ chapters: [], lines: [] });
  });
});

describe('readTemplateFile', () => {
  it('reads a text template', async () => {
    const file = pick('template.txt', strToU8('Introduction\nMethodology\nResults\nReferences\n'));
    const read = await readTemplateFile(file);
    expect(read.error).toBeUndefined();
    expect(read.chapters).toEqual([{ id: 'c1', title: 'Template headings', sections: ['Introduction', 'Methodology', 'Results', 'References'] }]);
  });

  it('a questionnaire is not a template', async () => {
    const read = await readTemplateFile(pick('questions.docx', docx([
      'Introduction', 'Methodology', 'Results', 'How old are you?', 'What is your role?', 'Which design fits?', 'Do you read papers?',
    ].map(text => para(run(text))).join(''))));
    expect(read).toEqual({ chapters: [], lines: [], error: NOT_A_TEMPLATE_MESSAGE });
  });

  it('a file without Methodology is not a template', async () => {
    const read = await readTemplateFile(pick('no-method.docx', docx(['Introduction', 'Results', 'Conclusion', 'References']
      .map(text => styled('Heading1', text)).join(''))));
    expect(read.error).toBe(NOT_A_TEMPLATE_MESSAGE);
  });

  it('a Word file with a heading-style template is read', async () => {
    const read = await readTemplateFile(pick('template.docx', docx([
      styled('Heading1', 'CHAPTER 1: INTRODUCTION'), styled('Heading2', 'Background of the Study'),
      styled('Heading1', 'CHAPTER 2: METHODOLOGY'), styled('Heading2', 'Research Design'),
      styled('Heading1', 'CHAPTER 3: RESULTS'),
    ].join(''))));
    expect(read.error).toBeUndefined();
    expect(read.chapters.map(chapter => chapter.title)).toEqual(['CHAPTER 1: INTRODUCTION', 'CHAPTER 2: METHODOLOGY', 'CHAPTER 3: RESULTS']);
  });

  it('an old .doc gets the parse-failure message', async () => {
    const read = await readTemplateFile(pick('old.doc', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])));
    expect(read.error).toBe('Could not parse the template file. No template will be sent.');
  });

  it('a PDF is unsupported and is not read', async () => {
    readBase64.mockClear();
    const read = await readTemplateFile({ name: 'template.pdf', uri: 'file:///template.pdf' });
    expect(read.error).toBe('Unsupported template file. Please upload a Word document (.docx) or a text file (.txt).');
    expect(readBase64).not.toHaveBeenCalled();
  });
});

// ---- buildTemplateToc

describe('buildTemplateToc', () => {
  it('lists the sections and appends References when the template has none', () => {
    expect(buildTemplateToc([{ id: 'c1', title: 'CHAPTER 1', sections: ['Background', 'Objectives'] }])).toEqual(['Background', 'Objectives', 'References']);
  });

  it('does not append a second References or Bibliography', () => {
    expect(buildTemplateToc([{ id: 'c1', title: 'CHAPTER 1', sections: ['Background', 'References'] }])).toEqual(['Background', 'References']);
    expect(buildTemplateToc([{ id: 'c1', title: 'CHAPTER 1', sections: ['Background', 'Bibliography'] }])).toEqual(['Background', 'Bibliography']);
  });

  it('a template of chapter titles alone, at least three of them, gives its titles', () => {
    expect(buildTemplateToc([
      { id: 'c1', title: 'Introduction', sections: [] }, { id: 'c2', title: 'Methodology', sections: [] }, { id: 'c3', title: 'Results', sections: [] },
    ])).toEqual(['Introduction', 'Methodology', 'Results', 'References']);
  });

  it('a chapter without sections sends its title among the sections', () => {
    expect(buildTemplateToc([
      { id: 'c1', title: 'Front matter', sections: [] }, { id: 'c2', title: 'Ch 2', sections: ['A'] },
    ])).toEqual(['Front matter', 'A', 'References']);
  });

  it('too few chapters with no sections give nothing', () => {
    expect(buildTemplateToc([])).toBeUndefined();
    expect(buildTemplateToc([{ id: 'c1', title: 'Introduction', sections: [] }, { id: 'c2', title: 'Results', sections: [] }])).toBeUndefined();
  });
});
