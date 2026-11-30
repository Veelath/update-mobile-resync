import AsyncStorage from '@react-native-async-storage/async-storage';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { checkTemplate, getSavedTemplates, isEnglish, saveTemplate, savedLabel } from '../src/services/templates';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const chapters = [{ title: 'CHAPTER I INTRODUCTION', sections: ['Rationale of the Study', 'Objectives of the Study'] }];

describe('isEnglish', () => {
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

describe('checkTemplate', () => {
  it('reports two-column and language problems before missing headings', () => {
    expect(checkTemplate({ chapters: [], twoColumn: true, text: '' })).toEqual({ status: 'two-column' });
    expect(checkTemplate({ chapters, twoColumn: false, text: '第一章 绪论 研究背景' })).toEqual({ status: 'language' });
    expect(checkTemplate({ chapters: [{ title: 'CHAPTER I', sections: [] }], twoColumn: false, text: 'CHAPTER I' })).toEqual({ status: 'empty' });
    expect(checkTemplate({ chapters, twoColumn: false, text: 'Rationale of the Study' })).toEqual({ status: 'ok', chapters });
  });
});

describe('saved templates', () => {
  beforeEach(() => AsyncStorage.clear());

  it('keeps the newest first and replaces a template saved again under the same name', async () => {
    await saveTemplate({ name: 'a.docx', source: 'file', chapters });
    await saveTemplate({ name: 'b.docx', source: 'file', chapters });
    await saveTemplate({ name: 'a.docx', source: 'file', chapters: [] });
    const saved = await getSavedTemplates();
    expect(saved.map((t) => t.name)).toEqual(['a.docx', 'b.docx']);
    expect(saved[0].chapters).toEqual([]);
  });

  it('ignores damaged storage', async () => {
    await AsyncStorage.setItem('saved_templates', '{not json');
    expect(await getSavedTemplates()).toEqual([]);
  });

  it('labels when a template was saved', () => {
    const now = new Date(2026, 10, 30, 15);
    expect(savedLabel(new Date(2026, 10, 30, 9).toISOString(), now)).toBe('Saved today');
    expect(savedLabel(new Date(2026, 10, 29, 22).toISOString(), now)).toBe('Saved yesterday');
    expect(savedLabel(new Date(2026, 10, 20).toISOString(), now)).toBe('Saved Nov 20');
  });
});
