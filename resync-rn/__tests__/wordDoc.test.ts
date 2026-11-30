import { describe, expect, it } from '@jest/globals';
import { strToU8, zipSync } from 'fflate';
import { base64ToBytes, parseDocx, parseTemplateOutline, parseTemplateToc, readWordFile, tocFromChapters } from '../src/services/wordDoc';

const para = (text: string) => `<w:p w:rsidR="1"><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const docx = (body: string) => zipSync({ 'word/document.xml': strToU8(`<w:document><w:body>${body}</w:body></w:document>`), 'word/media/a.png': new Uint8Array(8) });

describe('parseDocx', () => {
  it('reads paragraphs, sections and escaped characters from the document', () => {
    const doc = parseDocx(docx([para('CHAPTER I'), para('INTRODUCTION'), '<w:p w:rsidR="2"/>', para('Tom &amp; Ana study resale.')].join('')));
    expect(doc.blocks).toEqual([
      { kind: 'chapter', text: 'CHAPTER I · INTRODUCTION' },
      { kind: 'text', text: 'Tom & Ana study resale.' },
    ]);
    expect(doc.sections).toEqual([{ title: 'INTRODUCTION', words: 5 }]);
    expect(doc.words).toBe(5);
  });

  it('joins runs in a paragraph and keeps tabs as spaces', () => {
    const doc = parseDocx(docx('<w:p><w:r><w:t>One two.</w:t></w:r><w:r><w:tab/><w:t>Three.</w:t></w:r></w:p>'));
    expect(doc.blocks).toEqual([{ kind: 'text', text: 'One two. Three.' }]);
  });

  it('keeps alignment, bold, size and spacing when the document has them', () => {
    const doc = parseDocx(docx([
      '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="24"/></w:rPr><w:t>RESYNC: A SYSTEM</w:t></w:r></w:p>',
      '<w:p><w:pPr><w:jc w:val="left"/></w:pPr></w:p>',
      '<w:p><w:pPr><w:jc w:val="both"/></w:pPr><w:r><w:rPr><w:b w:val="0"/><w:sz w:val="20"/></w:rPr><w:t>Plain body text.</w:t></w:r></w:p>',
    ].join('')));
    expect(doc.blocks).toEqual([
      { kind: 'text', text: 'RESYNC: A SYSTEM', align: 'center', bold: true, size: 12 },
      { kind: 'text', text: 'Plain body text.', align: 'justify', size: 10, gap: true },
    ]);
  });

  it('rejects a zip that is not a Word document', () => {
    expect(() => parseDocx(zipSync({ 'a.txt': strToU8('x') }))).toThrow();
  });
});

describe('base64ToBytes', () => {
  it('decodes with and without padding', () => {
    expect(Array.from(base64ToBytes('TWFu'))).toEqual([77, 97, 110]);
    expect(Array.from(base64ToBytes('TWE='))).toEqual([77, 97]);
    expect(Array.from(base64ToBytes('TQ=='))).toEqual([77]);
  });

  it('round-trips a real zip', () => {
    const zip = docx(para('A sentence in the paper.'));
    const base64 = Buffer.from(zip).toString('base64');
    expect(parseDocx(base64ToBytes(base64)).words).toBe(5);
  });
});

describe('readWordFile', () => {
  it('does not try to read old .doc files', async () => {
    expect(await readWordFile({ name: 'paper.doc', uri: 'content://x' })).toBeNull();
  });
});

describe('template headings', () => {
  const styled = (style: string, text: string) => `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const template = (extra: string) => zipSync({
    'word/styles.xml': strToU8('<w:styles><w:style w:type="paragraph" w:styleId="custom1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="custom2"><w:name w:val="Heading 2"/></w:style><w:style w:type="paragraph" w:styleId="custom3"><w:name w:val="heading 3"/></w:style></w:styles>'),
    'word/document.xml': strToU8(`<w:document><w:body>${[
      styled('custom2', 'Ignored before chapter'), styled('custom1', 'First chapter'),
      styled('custom2', '1. Background of the Study'), styled('custom3', 'Chapter overview'),
      para('CHAPTER 1'), styled('custom2', '&quot;Methods,&quot;'),
      para('1. Introduction'), styled('custom3', 'Results'), extra,
    ].join('')}</w:body></w:document>`),
  });

  it('uses style names, keeps numbered and Chapter headings, and appends References once', () => {
    expect(parseTemplateToc(template(''))).toEqual(['1. Background of the Study', 'Chapter overview', 'Methods', 'Results', 'References']);
    expect(parseTemplateToc(template(styled('custom2', 'References')))).toEqual(['1. Background of the Study', 'Chapter overview', 'Methods', 'Results', 'References']);
  });

  it('groups sections under their chapters', () => {
    expect(parseTemplateOutline(template('')).chapters).toEqual([
      { title: 'First chapter', sections: ['1. Background of the Study', 'Chapter overview'] },
      { title: 'CHAPTER 1', sections: ['Methods'] },
      { title: '1. Introduction', sections: ['Results'] },
    ]);
  });

  it('joins a bare "CHAPTER I" line with the title under it, and keeps empty chapters', () => {
    const doc = zipSync({
      'word/styles.xml': strToU8('<w:styles><w:style w:styleId="h2"><w:name w:val="heading 2"/></w:style></w:styles>'),
      'word/document.xml': strToU8(`<w:document><w:body>${[
        para('CHAPTER I'), para('INTRODUCTION'), styled('h2', 'Rationale of the Study'),
        para('CHAPTER V CONCLUSION'),
      ].join('')}</w:body></w:document>`),
    });
    expect(parseTemplateOutline(doc).chapters).toEqual([
      { title: 'CHAPTER I INTRODUCTION', sections: ['Rationale of the Study'] },
      { title: 'CHAPTER V CONCLUSION', sections: [] },
    ]);
  });

  it('notices a two-column layout', () => {
    const page = (cols: string) => zipSync({ 'word/document.xml': strToU8(`<w:document><w:body>${para('CHAPTER 1')}<w:sectPr>${cols}</w:sectPr></w:body></w:document>`) });
    expect(parseTemplateOutline(page('<w:cols w:space="720"/>')).twoColumn).toBe(false);
    expect(parseTemplateOutline(page('<w:cols w:num="2" w:space="720"/>')).twoColumn).toBe(true);
  });

  describe('table of contents templates', () => {
    const tab = (...parts: string[]) => `<w:p><w:r>${parts.map((t) => `<w:t xml:space="preserve">${t}</w:t>`).join('<w:tab/>')}</w:r></w:p>`;
    const indented = (left: number, ...parts: string[]) =>
      `<w:p><w:pPr><w:ind w:left="${left}"/></w:pPr><w:r>${parts.map((t) => `<w:t xml:space="preserve">${t}</w:t>`).join('<w:tab/>')}</w:r></w:p>`;
    const toc = (body: string[]) => zipSync({ 'word/document.xml': strToU8(`<w:document><w:body>${body.join('')}</w:body></w:document>`) });

    it('reads chapters and page-numbered sections, skipping front matter and stopping at the appendices', () => {
      const doc = toc([
        tab('TABLE OF CONTENTS'), tab('ABSTRACT ', 'i'), tab('LIST OF TABLES', 'v'),
        tab('CHAPTER I           INTRODUCTION', '1'),
        tab('                                 Rationale of the Study', '1'),
        indented(2592, 'Program ', '41'),
        tab('CHAPTER II REVIEW OF RELATED LITERATURE', '10'),
        indented(2160, 'Related Studies', '14'),
        tab('CONCLUSION', '192'), tab('REFERENCES', '195'),
        tab('APPENDICES', '198'), indented(2160, 'APPENDIX A - Consultation Logs', '198'),
        tab('LIST OF TABLES'), tab('1Comparative Matrix', '15'),
      ]);
      expect(parseTemplateOutline(doc).chapters).toEqual([
        { title: 'CHAPTER I INTRODUCTION', sections: ['Rationale of the Study', 'Program'] },
        { title: 'CHAPTER II REVIEW OF RELATED LITERATURE', sections: ['Related Studies'] },
        { title: 'CONCLUSION', sections: [] },
        { title: 'REFERENCES', sections: [] },
      ]);
    });

    it('joins wrapped titles and keeps indented all-caps lines as sections', () => {
      const doc = toc([
        tab('CHAPTER'),
        tab('1    ', 'THE PROBLEM AND ITS SCOPE       ', '1'),
        tab('                           ', 'INTRODUCTION', '1'),
        indented(2880, 'Research Design                     ', '      52'),
        tab('2    ', 'PRESENTATION, ANALYSIS, AND    ', '67'),
        indented(720, 'INTERPRETATION OF DATA'),
        indented(720, '', 'Result of the Test of Hypothesis on the                  ', '93'),
        indented(1440, 'Significant Relationship between the'),
      ]);
      expect(parseTemplateOutline(doc).chapters).toEqual([
        { title: '1 THE PROBLEM AND ITS SCOPE', sections: ['INTRODUCTION', 'Research Design'] },
        { title: '2 PRESENTATION, ANALYSIS, AND INTERPRETATION OF DATA', sections: ['Result of the Test of Hypothesis on the Significant Relationship between the'] },
      ]);
    });

    it('prefers real headings when a template has both', () => {
      const doc = zipSync({
        'word/styles.xml': strToU8('<w:styles><w:style w:styleId="h2"><w:name w:val="heading 2"/></w:style></w:styles>'),
        'word/document.xml': strToU8(`<w:document><w:body>${[tab('CHAPTER I INTRODUCTION', '1'), tab('Background', '2'), para('CHAPTER I'), styled('h2', 'Rationale')].join('')}</w:body></w:document>`),
      });
      expect(parseTemplateOutline(doc).chapters.flatMap((c) => c.sections)).toEqual(['Rationale']);
    });
  });

  it('sends no headings when every section was removed', () => {
    expect(tocFromChapters([{ title: 'CHAPTER I', sections: [] }])).toEqual([]);
  });
});
