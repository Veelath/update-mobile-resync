import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { registerSessionEndedHandler, reportSessionEnded, resetSessionEnded } from '../src/services/sessionEvents';

describe('sessionEvents', () => {
  afterEach(() => {
    resetSessionEnded();
  });

  it('reports concurrent session failures once until a successful sign-in resets the guard', () => {
    const handler = jest.fn();
    const unsubscribe = registerSessionEndedHandler(handler);
    reportSessionEnded();
    reportSessionEnded();
    expect(handler).toHaveBeenCalledTimes(1);
    resetSessionEnded();
    reportSessionEnded();
    expect(handler).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
});
