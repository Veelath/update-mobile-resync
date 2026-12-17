import { describe, expect, it } from '@jest/globals';
import { CONTACT_EMAIL, LEGAL_UPDATED, PRIVACY_SECTIONS, TERMS_SECTIONS } from '../src/data/legalText';

// The text is copied from the website's src/data/legalText.tsx; these checks catch a dropped section or an empty paragraph.
describe('legal text', () => {
  it('has the website sections, in order', () => {
    expect(LEGAL_UPDATED).toBe('December 12, 2026');
    expect(TERMS_SECTIONS.map((s) => s.title)[0]).toBe('1. About these terms');
    expect(TERMS_SECTIONS).toHaveLength(20);
    expect(PRIVACY_SECTIONS).toHaveLength(15);
  });

  it('has no empty paragraphs and shows the contact address', () => {
    for (const section of [...TERMS_SECTIONS, ...PRIVACY_SECTIONS]) {
      expect(section.body.length).toBeGreaterThan(0);
      for (const paragraph of section.body) expect(paragraph.trim().length).toBeGreaterThan(0);
    }
    expect(PRIVACY_SECTIONS[PRIVACY_SECTIONS.length - 1].body[0]).toContain(CONTACT_EMAIL);
  });
});
