import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { SUPPORTED_LOCALE_CODES } from '../../i18n/locales';
import { writtenWords } from './titleBlockWords';

it.each(SUPPORTED_LOCALE_CODES)('knows the words an author has yet to type over, in %s', (code) => {
  const file = resolve(process.cwd(), `public/locales/${code}/panels.json`);
  const words = JSON.parse(readFileSync(file, 'utf8')).diagram.titleBlock.default;
  for (const field of ['title', 'subtitle', 'authorName'] as const)
    expect(writtenWords(field, words[field]), `add "${words[field]}"`).toBe('');
});

it('takes anything else as its author wrote it', () => {
  expect(writtenWords('title', ' Crane ')).toBe('Crane');
  expect(writtenWords('title', 'Subtitle')).toBe('Subtitle');
});
