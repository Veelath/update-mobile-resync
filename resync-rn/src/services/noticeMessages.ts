import type { Notice } from './notify';

export const profileSavedNotice = (): Notice => ({ kind: 'success', title: 'Profile saved', message: 'Saved to your account.' });
export const profileSaveFailedNotice = (): Notice => ({ kind: 'error', title: "Couldn't save your profile", message: 'We could not save your profile. Please try again.' });
export const settingsSavedNotice = (): Notice => ({ kind: 'success', title: 'Notification settings saved' });
export const settingsSaveFailedNotice = (): Notice => ({ kind: 'error', title: "Couldn't save your settings", message: 'Please try again.' });
export const unlockSuccessNotice = (charged: boolean, creditsRemaining?: number | null): Notice => ({
  kind: 'success',
  title: 'Full report unlocked',
  message: !charged
    ? 'No credit was used.'
    : creditsRemaining == null
      ? '1 credit used.'
      : `1 credit used. You have ${creditsRemaining} ${creditsRemaining === 1 ? 'credit' : 'credits'} left.`,
});
export const unlockFailedNotice = (message?: string): Notice => ({ kind: 'error', title: 'Unlock failed', message: message || 'Unlock failed. Try again.' });
export const copyFailedNotice = (): Notice => ({ kind: 'error', title: "Couldn't copy", message: 'Select the sentence and copy it yourself.' });
