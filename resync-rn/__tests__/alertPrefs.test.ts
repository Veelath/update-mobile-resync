import { describe, expect, it, jest } from '@jest/globals';
import { alertPrefsFromMetadata, alertPrefsToMetadata } from '../src/services/notifications';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() }));
jest.mock('../src/services/supabase', () => ({ supabase: { auth: { getSession: jest.fn() } } }));
jest.mock('../src/services/session', () => ({ getSession: jest.fn() }));
jest.mock('../src/navigation/navigationRef', () => ({ navigationRef: {} }));
jest.mock('../src/services/api', () => ({ getCreditPaymentsApi: jest.fn() }));

// Same keys and defaults as the website's lib/accountPrefs.ts.
describe('scan alert and sound switches on the account', () => {
  it('writes the website keys', () => {
    expect(alertPrefsToMetadata({ alerts: false, sound: true })).toEqual({ alerts_enabled: false, alert_sound: true });
  });

  it('reads the keys back and defaults both switches to on', () => {
    expect(alertPrefsFromMetadata({ alerts_enabled: false, alert_sound: true })).toEqual({ alerts: false, sound: true });
    expect(alertPrefsFromMetadata({ full_name: 'Ana' })).toEqual({ alerts: true, sound: true });
    expect(alertPrefsFromMetadata(null)).toEqual({ alerts: true, sound: true });
    expect(alertPrefsFromMetadata({ alert_sound: false })).toEqual({ alerts: true, sound: false });
  });
});
