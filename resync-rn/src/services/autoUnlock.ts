/** What a locked live report does when it is opened: unlock it now (a credit is used, or it is the free first report), ask for payment, or wait for the balance. */
export type UnlockStep = 'wait' | 'unlock' | 'pay';

export const nextUnlockStep = ({ credits, cost, firstFree }: { credits: number | null; cost: number; firstFree: boolean }): UnlockStep => {
  if (firstFree) return 'unlock';
  if (credits === null) return 'wait';
  return credits >= cost ? 'unlock' : 'pay';
};
