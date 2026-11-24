import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { getCreditBalanceApi } from './api';
import { notify } from './notify';

let creditFailureNotified = false;

export function reportCreditLoadFailure(): void {
  if (creditFailureNotified) return;
  creditFailureNotified = true;
  notify({ kind: 'error', title: "Couldn't load your credits", message: 'Pull down to refresh and try again.' });
}

export function resetCreditFailureStreak(): void {
  creditFailureNotified = false;
}

/** The account's real balance from the backend, refreshed whenever the screen is focused. Null until it loads. */
export const useCreditBalance = () => {
  const [balance, setBalance] = useState<number | null>(null);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      getCreditBalanceApi()
        .then((value) => {
          resetCreditFailureStreak();
          if (active) setBalance(value);
        })
        .catch(() => {
          reportCreditLoadFailure();
        });
      return () => {
        active = false;
      };
    }, []),
  );
  return [balance, setBalance] as const;
};
