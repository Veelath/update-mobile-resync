import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { avatarKey, pickAvatar, removeAvatar, saveAvatar } from '../src/services/avatar';

const mockPick = jest.fn<(...args: unknown[]) => Promise<unknown>>();
jest.mock('@react-native-documents/picker', () => ({ pick: (...args: unknown[]) => mockPick(...args), types: { images: 'image/*' } }));
jest.mock('../src/services/wordDoc', () => ({ readBase64: jest.fn(async () => 'QUJD') }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() }));

const storage = jest.mocked(AsyncStorage);

describe('profile picture (web dashboard/helpers.ts)', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('uses the website key for each user', () => {
    expect(avatarKey('u1')).toBe('resync_avatar_u1');
    expect(avatarKey(undefined)).toBe('resync_avatar_guest');
  });

  it('stores the picked JPEG as a data URL and removes it on request', async () => {
    mockPick.mockResolvedValue([{ uri: 'content://x', size: 1000, type: 'image/jpeg' }]);
    const picked = await pickAvatar();
    expect(picked).toEqual({ dataUrl: 'data:image/jpeg;base64,QUJD' });
    await saveAvatar('u1', 'data:image/jpeg;base64,QUJD');
    expect(storage.setItem).toHaveBeenCalledWith('resync_avatar_u1', 'data:image/jpeg;base64,QUJD');
    await removeAvatar('u1');
    expect(storage.removeItem).toHaveBeenCalledWith('resync_avatar_u1');
  });

  it('refuses other file types and files over 5 MB with the website messages', async () => {
    mockPick.mockResolvedValueOnce([{ uri: 'content://x', size: 1000, type: 'image/gif' }]);
    expect(await pickAvatar()).toEqual({ error: 'Please choose a JPEG or PNG image.' });
    mockPick.mockResolvedValueOnce([{ uri: 'content://x', size: 6 * 1024 * 1024, type: 'image/png' }]);
    expect(await pickAvatar()).toEqual({ error: 'That image is larger than 5 MB. Please choose a smaller one.' });
  });

  it('returns null when the person cancels the picker', async () => {
    mockPick.mockRejectedValue({ code: 'DOCUMENT_PICKER_CANCELED' });
    expect(await pickAvatar()).toBeNull();
  });
});
