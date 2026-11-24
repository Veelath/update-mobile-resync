type SessionEndedHandler = () => void;
type SessionEndedCleanup = () => void | Promise<void>;

let handler: SessionEndedHandler | null = null;
let cleanup: SessionEndedCleanup | null = null;
let reported = false;

export function registerSessionEndedHandler(next: SessionEndedHandler): () => void {
  handler = next;
  return () => {
    if (handler === next) { handler = null; }
  };
}

export function registerSessionEndedCleanup(next: SessionEndedCleanup): void {
  cleanup = next;
}

export function reportSessionEnded(): void {
  if (reported) { return; }
  reported = true;
  Promise.resolve(cleanup?.()).catch(() => {});
  handler?.();
}

export function resetSessionEnded(): void {
  reported = false;
}
