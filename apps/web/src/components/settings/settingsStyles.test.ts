import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WINDOW_FULL_SCREEN_QUERY } from '../ui/ModalFrame';

// Vitest's root is `apps/web`.
const HERE = resolve(process.cwd(), 'src/components/settings');

const modules = readdirSync(HERE, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.module.css'))
  .map((file) => ({ file, css: readFileSync(join(HERE, file), 'utf8') }));

const mediaIn = (css: string) =>
  [...css.matchAll(/@media\s+([^{]+?)\s*\{/g)].map(([, query]) => query!);

describe('the stylesheets of Settings', () => {
  it('take the window for a phone’s exactly where the window itself does', () => {
    // What the components draw goes by `useModalFullScreen('window')`; a stylesheet that went by a
    // width of its own would dress one layout as the other between the two.
    expect(modules.length).toBeGreaterThan(10);
    const near = modules.flatMap(({ file, css }) =>
      mediaIn(css)
        .filter((query) => /\b(?:7[0-4]\d|6\d\d|4[89]\d|5[01]\d)px/.test(query))
        .filter((query) => query !== WINDOW_FULL_SCREEN_QUERY)
        .map((query) => `${relative(HERE, join(HERE, file))}: ${query}`)
    );
    // A phone on its side, beside the picture: a layout of the phone's own.
    expect(
      near.filter((entry) => !entry.endsWith('(min-width: 560px) and (max-height: 500px)'))
    ).toEqual([]);
  });
});
