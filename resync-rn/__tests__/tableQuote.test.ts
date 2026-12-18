import { expect, test } from '@jest/globals';
import { quotesTable } from '../src/services/tableContent';

test('a prose sentence that uses a short table word is not a table quote, as on the website', () => {
  const cells = ['manuscript', 'web-based', 'the system checks every chapter against the others'];
  expect(quotesTable('Respondents suggested score history per manuscript.', cells)).toBe(false);
  expect(quotesTable('manuscript', cells)).toBe(true);
  expect(quotesTable('In short, the system checks every chapter against the others.', cells)).toBe(true);
});
