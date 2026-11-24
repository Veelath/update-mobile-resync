export type NoticeKind = 'success' | 'error' | 'info';

export type Notice = {
  kind: NoticeKind;
  title: string;
  message?: string;
  durationMs?: number;
};

type NoticeListener = (notice: Notice | null) => void;

const listeners = new Set<NoticeListener>();
let current: Notice | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

export function subscribeNotice(listener: NoticeListener): () => void {
  listeners.add(listener);
  listener(current);
  return () => listeners.delete(listener);
}

export function notify(notice: Notice): void {
  if (timer) { clearTimeout(timer); }
  current = notice;
  listeners.forEach((listener) => listener(current));
  timer = setTimeout(() => {
    current = null;
    timer = null;
    listeners.forEach((listener) => listener(null));
  }, notice.durationMs ?? 4000);
}

export function dismissNotice(): void {
  if (timer) { clearTimeout(timer); }
  timer = null;
  if (!current) { return; }
  current = null;
  listeners.forEach((listener) => listener(null));
}
