import { describe, expect, it } from '@jest/globals';
import { profileFromMetadata, profileToMetadata } from '../src/services/profileMeta';

describe('profile on the account', () => {
  it('writes the keys the website uses', () => {
    expect(profileToMetadata({ userName: 'Maria Clara Santos', contactNumber: '0917', userInstitution: 'DLSU', program: 'BSIT', yearLevel: '4th', researchTitle: 'T', emailAlerts: false })).toEqual({
      full_name: 'Maria Clara Santos', first_name: 'Maria', middle_name: '', last_name: 'Clara Santos',
      contact_number: '0917', university: 'DLSU', program: 'BSIT', year_level: '4th', research_title: 'T', alerts_enabled: false,
    });
  });

  it('only writes what changed', () => {
    expect(profileToMetadata({ emailAlerts: true })).toEqual({ alerts_enabled: true });
  });

  it('reads the account back, keeping the name typed in Resync over a refreshed Google full_name', () => {
    expect(profileFromMetadata({ full_name: 'Google Name', first_name: 'Maria', last_name: 'Santos', university: 'DLSU', alerts_enabled: false })).toEqual({
      userName: 'Maria Santos', userInstitution: 'DLSU', emailAlerts: false,
    });
  });

  it('works for a Google account that has only provider fields, and for an empty account', () => {
    expect(profileFromMetadata({ name: 'Ana Reyes' })).toEqual({ userName: 'Ana Reyes' });
    expect(profileFromMetadata(null)).toEqual({});
    expect(profileFromMetadata({ school: 'UST' })).toEqual({ userInstitution: 'UST' });
  });
});
