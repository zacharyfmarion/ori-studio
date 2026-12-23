import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SITE_OG_IMAGE, SITE_ORIGIN } from '../siteMeta';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('the picture a link to the site shows', () => {
  it('is the one index.html names, for both kinds of card', () => {
    const html = readFileSync(join(WEB, 'index.html'), 'utf8');
    expect(html).toContain(`<meta property="og:image" content="${SITE_OG_IMAGE}" />`);
    expect(html).toContain(`<meta name="twitter:image" content="${SITE_OG_IMAGE}" />`);
  });

  it('is a 1200×630 PNG in public/', () => {
    // Pages answers for a missing file with index.html and a 200, so a wrong name is no 404.
    const card = readFileSync(join(WEB, 'public', SITE_OG_IMAGE.slice(SITE_ORIGIN.length)));
    expect(card.subarray(1, 4).toString()).toBe('PNG');
    expect([card.readUInt32BE(16), card.readUInt32BE(20)]).toEqual([1200, 630]);
  });
});
