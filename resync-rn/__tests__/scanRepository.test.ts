import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/services/api', () => ({}));
import { getAllScans, removeScan, saveNewScan } from '../src/services/scanRepository';
import type { ScanItem } from '../src/data/scans';

const scan = (id: string): ScanItem => ({ id, title: `Report ${id}`, status: 'Completed', date: 'Nov 1, 2026', score: 80, url: id });

describe('removeScan', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    await saveNewScan(scan('a'));
    await saveNewScan(scan('b'));
  });

  it('removes the scan with that id from storage and returns the rest', async () => {
    const remaining = await removeScan('a');

    expect(remaining.map((s) => s.id)).toEqual(['b']);
    expect((await getAllScans()).map((s) => s.id)).toEqual(['b']);
  });

  it('leaves the list unchanged for an unknown id', async () => {
    const remaining = await removeScan('missing');

    expect(remaining.map((s) => s.id)).toEqual(['b', 'a']);
    expect((await getAllScans()).map((s) => s.id)).toEqual(['b', 'a']);
  });
});
