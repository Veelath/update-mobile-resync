import { useEffect, useState } from 'react';
import { ScanProgress } from './api';

export type ActiveScan = {
  title: string;
  progress: ScanProgress;
  /** When the scan started. */
  runningSince: number;
  /** The highest server progress reported so far, so every screen shows the same number and it never goes back. */
  percent?: number;
};

let current: ActiveScan | null = null;
const listeners = new Set<(scan: ActiveScan | null) => void>();

const publish = (scan: ActiveScan | null) => {
  current = scan;
  listeners.forEach((listener) => listener(scan));
};

export const startActiveScan = (title: string, progress: ScanProgress) =>
  publish({ title, progress, runningSince: Date.now(), percent: progress.percent });

export const updateActiveScan = (progress: ScanProgress) => {
  if (!current) return;
  const percent = progress.percent === undefined ? current.percent : Math.max(current.percent ?? 0, progress.percent);
  publish({ ...current, progress, percent });
};

export const clearActiveScan = () => publish(null);

/** The scan running right now, so screens other than Upload can show it. */
export const useActiveScan = (): ActiveScan | null => {
  const [scan, setScan] = useState(current);
  useEffect(() => {
    setScan(current);
    listeners.add(setScan);
    return () => {
      listeners.delete(setScan);
    };
  }, []);
  return scan;
};
