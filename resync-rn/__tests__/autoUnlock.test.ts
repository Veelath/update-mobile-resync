import { describe, expect, it } from '@jest/globals';
import { nextUnlockStep } from '../src/services/autoUnlock';

describe('nextUnlockStep', () => {
  it('unlocks by itself when the student has a credit for it', () => {
    expect(nextUnlockStep({ credits: 1, cost: 1, firstFree: false })).toBe('unlock');
    expect(nextUnlockStep({ credits: 5, cost: 2, firstFree: false })).toBe('unlock');
  });

  it('asks for payment when the credits do not cover the report', () => {
    expect(nextUnlockStep({ credits: 0, cost: 1, firstFree: false })).toBe('pay');
    expect(nextUnlockStep({ credits: 1, cost: 2, firstFree: false })).toBe('pay');
  });

  it('waits while the balance is still loading', () => {
    expect(nextUnlockStep({ credits: null, cost: 1, firstFree: false })).toBe('wait');
  });

  it('unlocks a first free report without a credit', () => {
    expect(nextUnlockStep({ credits: 0, cost: 1, firstFree: true })).toBe('unlock');
    expect(nextUnlockStep({ credits: null, cost: 1, firstFree: true })).toBe('unlock');
  });
});
