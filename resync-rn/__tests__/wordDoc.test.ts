import { describe, expect, it } from '@jest/globals';
import { strToU8, zipSync } from 'fflate';
import { base64ToBytes, parseDocx, parseTemplateToc, readWordFile } from '../src/services/wordDoc';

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
});
