import { afterEach, expect, it } from 'vitest';
import { setLang } from '../../i18n';
import { errorText } from '../../i18n/messages';
import { MAX_CUSTOM_TABLES } from '../customTables';

afterEach(() => setLang('en'));

it('translates the limit on custom tables, number included', () => {
  const message = `You can keep at most ${MAX_CUSTOM_TABLES} custom tables.`;
  expect(errorText(message)).toBe(message);
  setLang('sv');
  expect(errorText(message)).toBe(`Du kan ha högst ${MAX_CUSTOM_TABLES} egna bord.`);
});
