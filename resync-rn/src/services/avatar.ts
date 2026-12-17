import AsyncStorage from '@react-native-async-storage/async-storage';
import { readBase64 } from './wordDoc';

// The profile picture the website keeps in the browser (dashboard/helpers.ts): the same per-user key, a data URL.
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
// The phone cannot resize a photo without a new library, so the saved copy is capped: AsyncStorage holds ~6 MB in total.
export const AVATAR_STORED_MAX_CHARS = 1_500_000;
export const AVATAR_TYPES = ['image/jpeg', 'image/png'];

export const avatarKey = (userId?: string) => `resync_avatar_${userId || 'guest'}`;

export async function loadAvatar(userId?: string): Promise<string | null> {
  try {
    return (await AsyncStorage.getItem(avatarKey(userId))) || null;
  } catch {
    return null;
  }
}

export async function removeAvatar(userId?: string): Promise<void> {
  await AsyncStorage.removeItem(avatarKey(userId));
}

export type AvatarPick = { dataUrl: string } | { error: string } | null;

/** Picks a JPEG or PNG and turns it into the stored data URL. Null when the person cancels. */
export async function pickAvatar(): Promise<AvatarPick> {
  let file: { uri?: string; size?: number | null; type?: string | null } | undefined;
  try {
    const picker = require('@react-native-documents/picker');
    const res = await picker.pick({ mode: 'open', type: [picker.types.images] });
    file = res?.[0];
  } catch {
    return null;
  }
  if (!file?.uri) return null;
  const mime = (file.type || '').toLowerCase();
  if (!AVATAR_TYPES.includes(mime)) return { error: 'Please choose a JPEG or PNG image.' };
  if ((file.size ?? 0) > AVATAR_MAX_BYTES) return { error: 'That image is larger than 5 MB. Please choose a smaller one.' };
  try {
    const base64 = await readBase64(file.uri);
    const dataUrl = `data:${mime};base64,${base64}`;
    if (!base64 || dataUrl.length > AVATAR_STORED_MAX_CHARS) return { error: 'That image is too large to keep on this phone. Please choose a smaller one.' };
    return { dataUrl };
  } catch {
    return { error: "We couldn't read that image. Please try another file." };
  }
}

export async function saveAvatar(userId: string | undefined, dataUrl: string): Promise<void> {
  await AsyncStorage.setItem(avatarKey(userId), dataUrl);
}
