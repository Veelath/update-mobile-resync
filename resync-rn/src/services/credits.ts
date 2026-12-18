import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { getCreditBalanceApi } from './api';
import { notify } from './notify';

/** The balance can stall in the session lookup, which the HTTP timeout does not cover: after this the load counts as failed. */
export const BALANCE_TIMEOUT_MS = 15000;

let creditFailureNotified = false;

const changeListeners = new Set<() => void>();
/** Tells every screen showing credits to load them again, after a checkout is paid. */
export function announceCreditsChanged(): void {
  changeListeners.forEach((listener) => listener());
}
export function onCreditsChanged(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => { changeListeners.delete(listener); };
}

export function reportCreditLoadFailure(): void {
  if (creditFailureNotified) return;
  creditFailureNotified = true;
  notify({ kind: 'error', title: "Couldn't load your credits", message: 'Pull down to refresh and try again.' });
}

export function resetCreditFailureStreak(): void {
  creditFailureNotified = false;
}

/** Rejects when the promise has not settled in `ms`, so a stalled request ends as a failure instead of waiting forever. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Credit balance timed out')), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

/** The account's real balance from the backend, refreshed whenever the screen is focused. Null until it loads, and still null with
 *  `failed` set when it could not be loaded (retry loads it again). */
export const useCreditBalance = () => {
  const [balance, setBalance] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => onCreditsChanged(() => setVersion((v) => v + 1)), []);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      withTimeout(getCreditBalanceApi(), BALANCE_TIMEOUT_MS)
        .then((value) => {
          resetCreditFailureStreak();
          if (active) { setBalance(value); setFailed(false); }
        })
        .catch(() => {
          if (active) setFailed(true);
          reportCreditLoadFailure();
        });
      return () => {
        active = false;
      };
    }, [version]),
  );
  const retry = useCallback(() => setVersion((v) => v + 1), []);
  return [balance, setBalance, { failed, retry }] as const;
};
