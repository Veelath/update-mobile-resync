import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { dismissNotice, notify, subscribeNotice } from '../src/services/notify';

describe('notify', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    dismissNotice();
  });

  afterEach(() => {
    dismissNotice();
    jest.useRealTimers();
  });

  it('delivers notices and supports unsubscribing', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeNotice(listener);
    notify({ kind: 'success', title: 'Saved' });
    expect(listener).toHaveBeenLastCalledWith({ kind: 'success', title: 'Saved' });
    unsubscribe();
    notify({ kind: 'error', title: 'Failed' });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('replaces the current notice and restarts its timer', () => {
    const listener = jest.fn();
    subscribeNotice(listener);
    notify({ kind: 'success', title: 'First', durationMs: 4000 });
    jest.advanceTimersByTime(3999);
    notify({ kind: 'error', title: 'Second' });
    jest.advanceTimersByTime(3999);
    expect(listener).toHaveBeenLastCalledWith({ kind: 'error', title: 'Second' });
    jest.advanceTimersByTime(1);
    expect(listener).toHaveBeenLastCalledWith(null);
  });

  it('uses four seconds by default and accepts a custom duration', () => {
    const listener = jest.fn();
    subscribeNotice(listener);
    notify({ kind: 'success', title: 'Default' });
    jest.advanceTimersByTime(3999);
    expect(listener).not.toHaveBeenLastCalledWith(null);
    jest.advanceTimersByTime(1);
    expect(listener).toHaveBeenLastCalledWith(null);
    notify({ kind: 'info', title: 'Custom', durationMs: 1000 });
    jest.advanceTimersByTime(999);
    expect(listener).not.toHaveBeenLastCalledWith(null);
    jest.advanceTimersByTime(1);
    expect(listener).toHaveBeenLastCalledWith(null);
  });
});
