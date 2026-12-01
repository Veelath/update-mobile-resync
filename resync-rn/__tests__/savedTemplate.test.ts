import AsyncStorage from '@react-native-async-storage/async-storage';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { deleteSavedTemplate, readSavedTemplate, SAVED_TEMPLATE_KEY, saveTemplate } from '../src/services/savedTemplate';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const chapters = [{ id: 'c1', title: 'Methodology', sections: ['Research Design'] }];

beforeEach(() => AsyncStorage.clear());

describe('saved template', () => {
  it('saves headings and the file name, and reads them back', async () => {
    await saveTemplate(chapters, 'school.docx');
    const read = await readSavedTemplate();
    expect(read).toEqual({ chapters, savedAt: expect.any(String), checked: true, fileName: 'school.docx' });
  });

  it('saves headings without a file name', async () => {
    await saveTemplate(chapters);
    const read = await readSavedTemplate();
    expect(read?.chapters).toEqual(chapters);
    expect(read?.fileName).toBeUndefined();
  });

  it('keeps no file data: only the headings, the date, the check and the name', async () => {
    await saveTemplate(chapters, 'school.docx');
    const stored = JSON.parse((await AsyncStorage.getItem(SAVED_TEMPLATE_KEY)) ?? 'null');
    expect(Object.keys(stored).sort()).toEqual(['chapters', 'checked', 'fileName', 'savedAt']);
  });

  it('a second save replaces the first', async () => {
    await saveTemplate(chapters, 'old.docx');
    await saveTemplate([{ id: 'c1', title: 'Results', sections: [] }]);
    const read = await readSavedTemplate();
    expect(read?.chapters).toEqual([{ id: 'c1', title: 'Results', sections: [] }]);
    expect(read?.fileName).toBeUndefined();
  });

  it('delete removes the saved template', async () => {
    await saveTemplate(chapters);
    await deleteSavedTemplate();
    expect(await readSavedTemplate()).toBeNull();
  });

  it('nothing saved is no template', async () => {
    expect(await readSavedTemplate()).toBeNull();
  });

  it('damaged JSON is no template', async () => {
    await AsyncStorage.setItem(SAVED_TEMPLATE_KEY, '{not json');
    expect(await readSavedTemplate()).toBeNull();
  });

  it('a value of the wrong shape is no template', async () => {
    for (const value of ['null', '{}', '{"chapters":"x"}', '{"chapters":[{"title":1,"sections":[]}]}', '{"chapters":[{"title":"A","sections":[1]}]}']) {
      await AsyncStorage.setItem(SAVED_TEMPLATE_KEY, value);
      expect(await readSavedTemplate()).toBeNull();
    }
  });
});
