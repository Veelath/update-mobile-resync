import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import {
  decideLeftover,
  forgetOpenReport,
  loadOpenReport,
  QUICK_RETURN_MS,
  rememberOpenReport,
  touchOpenReport,
  type LeftoverDeps,
  type OpenReport,
} from '../src/services/openReport';

const NOW = 10_000_000_000;
const marker = (seenAt: number, userId = 'user-a'): OpenReport => ({ id: 'scan-1', userId, seenAt });

/** A fresh copy of the module, so the once-per-process flag starts unset. */
const freshHandleLeftover = (): ((deps: LeftoverDeps) => Promise<string | null>) => {
  let handle!: (deps: LeftoverDeps) => Promise<string | null>;
  jest.isolateModules(() => {
    handle = require('../src/services/openReport').handleLeftoverReport;
  });
  return handle;
};

const makeDeps = (overrides: Partial<LeftoverDeps> = {}) => {
  const deps = {
    now: NOW,
    currentUserId: 'user-a',
    loadMarker: jest.fn<() => Promise<OpenReport | null>>(async () => marker(NOW - 1000)),
    forgetMarker: jest.fn<() => Promise<void>>(async () => {}),
    discardScanApi: jest.fn<(id: string) => Promise<boolean>>(async () => true),
    removeScan: jest.fn<(id: string) => Promise<void>>(async () => {}),
    ...overrides,
  };
  return deps;
};

describe('decideLeftover', () => {
  it('does nothing when no report is saved', () => {
    expect(decideLeftover(null, 'user-a', NOW)).toBe('none');
  });

  it('leaves the marker alone when it belongs to another account', () => {
    expect(decideLeftover(marker(NOW), 'user-b', NOW)).toBe('other-account');
    expect(decideLeftover(marker(NOW - QUICK_RETURN_MS * 5), 'user-b', NOW)).toBe('other-account');
    expect(decideLeftover(marker(NOW), null, NOW)).toBe('other-account');
  });

  it('reopens a report seen within the last 30 minutes', () => {
    expect(decideLeftover(marker(NOW), 'user-a', NOW)).toBe('reopen');
    expect(decideLeftover(marker(NOW - QUICK_RETURN_MS + 1), 'user-a', NOW)).toBe('reopen');
  });

  it('deletes a report last seen 30 minutes ago or more (boundary is exactly 30 minutes)', () => {
    expect(QUICK_RETURN_MS).toBe(30 * 60 * 1000);
    expect(decideLeftover(marker(NOW - QUICK_RETURN_MS), 'user-a', NOW)).toBe('delete');
    expect(decideLeftover(marker(NOW - QUICK_RETURN_MS - 1), 'user-a', NOW)).toBe('delete');
  });
});

describe('saved marker', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('remembers, touches and forgets the open report under its key', async () => {
    await rememberOpenReport('scan-1', 'user-a', NOW);
    expect(JSON.parse((await AsyncStorage.getItem('resync_open_report_v1')) ?? 'null')).toEqual(marker(NOW));

    await touchOpenReport(NOW + 60_000);
    expect(await loadOpenReport()).toEqual(marker(NOW + 60_000));

    await forgetOpenReport();
    expect(await loadOpenReport()).toBeNull();
  });

  it('touching with nothing remembered saves nothing', async () => {
    await touchOpenReport(NOW);
    expect(await loadOpenReport()).toBeNull();
  });

  it('treats saved text that is not a marker as nothing saved', async () => {
    await AsyncStorage.setItem('resync_open_report_v1', '{"id":5}');
    expect(await loadOpenReport()).toBeNull();
    await AsyncStorage.setItem('resync_open_report_v1', 'not json');
    expect(await loadOpenReport()).toBeNull();
  });
});

describe('handleLeftoverReport', () => {
  it('does nothing when nothing is saved', async () => {
    const deps = makeDeps({ loadMarker: jest.fn<() => Promise<OpenReport | null>>(async () => null) });
    await expect(freshHandleLeftover()(deps)).resolves.toBeNull();
    expect(deps.discardScanApi).not.toHaveBeenCalled();
    expect(deps.removeScan).not.toHaveBeenCalled();
    expect(deps.forgetMarker).not.toHaveBeenCalled();
  });

  it('reopens a report seen within 30 minutes and deletes nothing', async () => {
    const deps = makeDeps({ loadMarker: jest.fn<() => Promise<OpenReport | null>>(async () => marker(NOW - 5 * 60_000)) });
    await expect(freshHandleLeftover()(deps)).resolves.toBe('scan-1');
    expect(deps.discardScanApi).not.toHaveBeenCalled();
    expect(deps.removeScan).not.toHaveBeenCalled();
    expect(deps.forgetMarker).not.toHaveBeenCalled();
  });

  it('deletes an old report: server success removes the phone copy and the marker', async () => {
    const deps = makeDeps({ loadMarker: jest.fn<() => Promise<OpenReport | null>>(async () => marker(NOW - QUICK_RETURN_MS)) });
    await expect(freshHandleLeftover()(deps)).resolves.toBeNull();
    expect(deps.discardScanApi).toHaveBeenCalledWith('scan-1');
    expect(deps.removeScan).toHaveBeenCalledWith('scan-1');
    expect(deps.forgetMarker).toHaveBeenCalledTimes(1);
  });

  it('never deletes the report being opened right now (for example from a notification), as on the website', async () => {
    const deps = makeDeps({ openingId: 'scan-1', loadMarker: jest.fn<() => Promise<OpenReport | null>>(async () => marker(NOW - QUICK_RETURN_MS * 4)) });
    await expect(freshHandleLeftover()(deps)).resolves.toBeNull();
    expect(deps.discardScanApi).not.toHaveBeenCalled();
    expect(deps.removeScan).not.toHaveBeenCalled();
    expect(deps.forgetMarker).not.toHaveBeenCalled();
  });

  it('keeps the marker and the phone copy when the server refuses the delete', async () => {
    const deps = makeDeps({
      loadMarker: jest.fn<() => Promise<OpenReport | null>>(async () => marker(NOW - QUICK_RETURN_MS)),
      discardScanApi: jest.fn<(id: string) => Promise<boolean>>(async () => false),
    });
    await expect(freshHandleLeftover()(deps)).resolves.toBeNull();
    expect(deps.removeScan).not.toHaveBeenCalled();
    expect(deps.forgetMarker).not.toHaveBeenCalled();
  });

  it('never throws, and keeps both when the server call rejects', async () => {
    const deps = makeDeps({
      loadMarker: jest.fn<() => Promise<OpenReport | null>>(async () => marker(NOW - QUICK_RETURN_MS)),
      discardScanApi: jest.fn<(id: string) => Promise<boolean>>(async () => { throw new Error('network down'); }),
    });
    await expect(freshHandleLeftover()(deps)).resolves.toBeNull();
    expect(deps.removeScan).not.toHaveBeenCalled();
    expect(deps.forgetMarker).not.toHaveBeenCalled();
  });

  it('touches nothing when the marker belongs to another account', async () => {
    const deps = makeDeps({ loadMarker: jest.fn<() => Promise<OpenReport | null>>(async () => marker(NOW - QUICK_RETURN_MS * 3, 'user-b')) });
    await expect(freshHandleLeftover()(deps)).resolves.toBeNull();
    expect(deps.discardScanApi).not.toHaveBeenCalled();
    expect(deps.removeScan).not.toHaveBeenCalled();
    expect(deps.forgetMarker).not.toHaveBeenCalled();
  });

  it('runs only once per app process', async () => {
    const handle = freshHandleLeftover();
    const first = makeDeps({ loadMarker: jest.fn<() => Promise<OpenReport | null>>(async () => marker(NOW)) });
    await expect(handle(first)).resolves.toBe('scan-1');

    const second = makeDeps({ loadMarker: jest.fn<() => Promise<OpenReport | null>>(async () => marker(NOW)) });
    await expect(handle(second)).resolves.toBeNull();
    expect(second.loadMarker).not.toHaveBeenCalled();
  });
});
