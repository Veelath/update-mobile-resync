import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/services/api', () => ({ unlockScanApi: jest.fn() }));
import { unlockScanApi } from '../src/services/api';
import { getAllScans, getScan, removeScan, saveNewScan, unlockScan } from '../src/services/scanRepository';
import type { BackendScanResult, ScanItem } from '../src/data/scans';

const INDEX_KEY = 'resync_scans_index_v2';
const OLD_KEY = 'resync_stored_scans_v1';
const FLAG_KEY = 'resync_scan_storage_v2_done';
const BIG = 1_200_000;

const unlock = unlockScanApi as jest.MockedFunction<typeof unlockScanApi>;
const getItemMock = AsyncStorage.getItem as jest.Mock;
const multiSetMock = AsyncStorage.multiSet as jest.Mock;

const scan = (id: string): ScanItem => ({ id, title: `Report ${id}`, status: 'Completed', date: 'Nov 1, 2026', score: 80, url: id });

/** A report whose result has one string field of exactly BIG characters. */
const bigResult = (id: string, size = BIG) => ({ analysis_run_id: id, manuscript_title: `Title ${id}`, overall_coherence_score: 80, body: `${id}-`.padEnd(size, 'x') }) as unknown as BackendScanResult;
const bigScan = (id: string, size = BIG): ScanItem => ({ ...scan(id), result: bigResult(id, size) });

const keys = async () => (await AsyncStorage.getAllKeys()).filter((k) => k !== FLAG_KEY).sort();
const indexIds = async () => JSON.parse((await AsyncStorage.getItem(INDEX_KEY)) ?? '[]').map((e: ScanItem) => e.id);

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

describe('one value per report', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    await saveNewScan(bigScan('a'));
    await saveNewScan(bigScan('b'));
    await saveNewScan(bigScan('c'));
  });

  it('returns all reports newest first with identical results', async () => {
    const all = await getAllScans();

    expect(all.map((s) => s.id)).toEqual(['c', 'b', 'a']);
    expect(all[0].result).toEqual(bigResult('c'));
    expect(all[2].result).toEqual(bigResult('a'));
  });

  it('splits each result into pieces of at most 500,000 characters under its own keys', async () => {
    expect(await keys()).toEqual(['resync_scan_v2:a:0', 'resync_scan_v2:a:1', 'resync_scan_v2:a:2', 'resync_scan_v2:b:0', 'resync_scan_v2:b:1', 'resync_scan_v2:b:2', 'resync_scan_v2:c:0', 'resync_scan_v2:c:1', 'resync_scan_v2:c:2', INDEX_KEY].sort());
    const piece0 = await AsyncStorage.getItem('resync_scan_v2:a:0');
    expect(piece0!.length).toBe(500_000);
    const index = JSON.parse((await AsyncStorage.getItem(INDEX_KEY))!);
    expect(index.map((e: { parts: number }) => e.parts)).toEqual([3, 3, 3]);
    expect(index[0]).not.toHaveProperty('result');
    expect(index[0]).toMatchObject({ id: 'c', title: 'Report c' });
  });

  it('getScan returns one report with its result, and null for an unknown id', async () => {
    expect(await getScan('b')).toMatchObject({ id: 'b', result: bigResult('b') });
    expect(await getScan('missing')).toBeNull();
  });

  it('skips a report with a corrupted piece and keeps the others, the index included', async () => {
    // A bare quote inside the body string closes it early, so the joined text is no longer valid JSON.
    await AsyncStorage.setItem('resync_scan_v2:b:1', '"');

    expect((await getAllScans()).map((s) => s.id)).toEqual(['c', 'a']);
    await saveNewScan(scan('d'));
    expect(await indexIds()).toEqual(['d', 'c', 'b', 'a']);
  });

  it('skips a report whose piece was deleted and keeps the others', async () => {
    await AsyncStorage.removeItem('resync_scan_v2:a:0');

    expect((await getAllScans()).map((s) => s.id)).toEqual(['c', 'b']);
    await saveNewScan(scan('d'));
    expect(await indexIds()).toEqual(['d', 'c', 'b', 'a']);
  });

  it('returns [] and writes nothing when the index cannot be read', async () => {
    const before = await keys();
    const realGet = getItemMock.getMockImplementation() as (...args: unknown[]) => Promise<unknown>;
    getItemMock.mockImplementation(async (...args: unknown[]) => {
      if (args[0] === INDEX_KEY) throw new Error('unreadable');
      return realGet(...args);
    });
    try {
      expect(await getAllScans()).toEqual([]);
      await expect(saveNewScan(scan('d'))).rejects.toThrow('unreadable');
    } finally {
      getItemMock.mockImplementation(realGet);
    }

    expect(await keys()).toEqual(before);
    expect(await indexIds()).toEqual(['c', 'b', 'a']);
  });

  it('rejects the save and leaves the index unchanged when storage fails during the write', async () => {
    multiSetMock.mockImplementationOnce(async () => { throw new Error('disk full'); });

    await expect(saveNewScan(bigScan('d'))).rejects.toThrow('disk full');

    expect(await indexIds()).toEqual(['c', 'b', 'a']);
    expect((await getAllScans()).map((s) => s.id)).toEqual(['c', 'b', 'a']);
  });

  it('removeScan deletes the pieces of that report only', async () => {
    await removeScan('b');

    const remaining = await keys();
    expect(remaining.some((k) => k.startsWith('resync_scan_v2:b:'))).toBe(false);
    expect(remaining).toContain('resync_scan_v2:a:2');
    expect((await getAllScans()).map((s) => s.id)).toEqual(['c', 'a']);
  });

  it('unlockScan updates only that report and removes stale pieces when it shrinks', async () => {
    const shortResult = { analysis_run_id: 'b', manuscript_title: 'Unlocked', overall_coherence_score: 90, access: { unlocked: true }, credits_remaining: 2, body: 'short' } as unknown as BackendScanResult;
    unlock.mockResolvedValue({ result: shortResult, unlock: { charged: true, credits_remaining: 2 } } as never);

    const { scan: updated, charged } = await unlockScan('b');

    expect(charged).toBe(true);
    expect(updated).toMatchObject({ id: 'b', title: 'Unlocked', unlocked: true, creditsRemaining: 2 });
    expect(updated.result).toEqual(shortResult);
    expect(await keys()).not.toContain('resync_scan_v2:b:1');
    expect(await keys()).toContain('resync_scan_v2:b:0');
    expect((await getAllScans()).map((s) => s.id)).toEqual(['c', 'b', 'a']);
    expect((await getAllScans()).find((s) => s.id === 'c')!.result).toEqual(bigResult('c'));
    expect((await getAllScans()).find((s) => s.id === 'b')!.result).toEqual(shortResult);
  });
});

describe('one-time removal of the old list', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('removes the old key once and sets the flag, and does not touch it again', async () => {
    await AsyncStorage.setItem(OLD_KEY, JSON.stringify([scan('old')]));

    await getAllScans();

    expect(await AsyncStorage.getItem(OLD_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(FLAG_KEY)).toBe('1');

    await AsyncStorage.setItem(OLD_KEY, 'left behind');
    await getAllScans();

    expect(await AsyncStorage.getItem(OLD_KEY)).toBe('left behind');
  });
});
