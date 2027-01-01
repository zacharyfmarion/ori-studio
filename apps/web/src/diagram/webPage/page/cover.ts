import styles from './cover.module.css';
import { make, outsideLink } from './element';
import type { PageCover } from './pageData';
import { taggedParts } from './pageWords';

const MADE_WITH = 'https://oristudio.dev';

/** What the model is, before its first step. */
export function cover(
  { title, subtitle, note, credits }: PageCover,
  { madeWith }: { madeWith: string }
): HTMLElement {
  const made = taggedParts(madeWith).map(({ tag, text }) =>
    tag ? outsideLink(MADE_WITH, text) : text
  );
  return make(
    'section',
    { class: styles.cover },
    make('h1', { class: styles.title, dir: 'auto' }, title),
    subtitle !== '' && make('p', { class: styles.subtitle, dir: 'auto' }, subtitle),
    note !== '' && make('p', { class: styles.note, dir: 'auto' }, note),
    credits.length > 0 &&
      make(
        'dl',
        { class: styles.credits },
        ...credits.map(({ label, value }) =>
          make('div', {}, make('dt', {}, label), make('dd', { dir: 'auto' }, value))
        )
      ),
    make('p', { class: styles.made }, ...made)
  );
}
