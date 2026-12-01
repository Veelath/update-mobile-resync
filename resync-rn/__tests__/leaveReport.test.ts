import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../src/services/api', () => ({ discardScanApi: jest.fn() }));
import { discardScanApi } from '../src/services/api';
import { leaveReport } from '../src/services/leaveReport';
import { loadOpenReport, rememberOpenReport } from '../src/services/openReport';
import { getAllScans, saveNewScan } from '../src/services/scanRepository';
import { dismissNotice, Notice, subscribeNotice } from '../src/services/notify';
import type { ScanItem } from '../src/data/scans';

const discard = discardScanApi as jest.MockedFunction<typeof discardScanApi>;

const scan = (id: string): ScanItem => ({ id, title: `Report ${id}`, status: 'Completed', date: 'Nov 1, 2026', score: 80, url: id });

describe('leaveReport', () => {
  let notices: Notice[];
  let unsubscribe: () => void;

  beforeEach(async () => {
    await AsyncStorage.clear();
    dismissNotice();
    discard.mockReset();
    notices = [];
    unsubscribe = subscribeNotice((notice) => { if (notice) notices.push(notice); });
    await saveNewScan(scan('keep'));
    await saveNewScan(scan('gone'));
  });

  afterEach(() => { unsubscribe(); dismissNotice(); });

  it('deletes on the server, removes only that scan from the phone and shows the success notice', async () => {
    discard.mockResolvedValue(true);

    await expect(leaveReport('gone')).resolves.toEqual({ deletedOnServer: true });

    expect(discard).toHaveBeenCalledWith('gone');
    expect((await getAllScans()).map((s) => s.id)).toEqual(['keep']);
    expect(notices.at(-1)).toEqual({ kind: 'success', title: 'Report deleted', message: 'Your report was removed from our servers.' });
  });

  it('still removes the scan from the phone and shows the error notice when the server delete fails', async () => {
    discard.mockResolvedValue(false);

    await expect(leaveReport('gone')).resolves.toEqual({ deletedOnServer: false });

    expect((await getAllScans()).map((s) => s.id)).toEqual(['keep']);
    expect(notices.at(-1)).toEqual({ kind: 'error', title: "Couldn't delete this report", message: 'We could not remove it from our servers right now.' });
  });

  it('forgets the remembered open report once the person has left', async () => {
    discard.mockResolvedValue(false);
    await rememberOpenReport('gone', 'user-a', Date.now());

    await leaveReport('gone');

    expect(await loadOpenReport()).toBeNull();
  });

  it('does not throw when the server call rejects', async () => {
    discard.mockRejectedValue(new Error('network down'));

    await expect(leaveReport('gone')).resolves.toEqual({ deletedOnServer: false });

    expect((await getAllScans()).map((s) => s.id)).toEqual(['keep']);
  });
});
