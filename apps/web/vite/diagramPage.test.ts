import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { bundlePage, insideScript } from './diagramPage';

/** In characters, which are bytes for nearly all of it. It is in every file that is exported. */
const MOST = { script: 230_000, style: 30_000 };

/** What only the app has: with any of it in the page, the page would be the app. */
const APPS_OWN =
  /node_modules\/(react|react-dom|zustand|i18next|react-i18next|posthog-js|@sentry)\/|\/src\/(store|components|engine|generated|analytics|monitoring|i18n|workspaces|platform)\/|\.wasm/;

describe('the page that goes into every exported file', () => {
  let page: Awaited<ReturnType<typeof bundlePage>>;
  beforeAll(async () => {
    page = await bundlePage(
      fileURLToPath(new URL('../src/diagram/webPage/page/pageEntry.ts', import.meta.url))
    );
  });

  it('has none of the app in it but what draws the paper', () => {
    expect(page.modules.length).toBeGreaterThan(40);
    expect(page.modules.filter((file) => APPS_OWN.test(file))).toEqual([]);
  });

  it('runs as it is, anywhere', () => {
    expect(page.script).not.toMatch(/\bprocess\.env\b|\bimport\.meta\b|\bimport\(/);
    expect(page.style).not.toMatch(/@import|url\(/);
    expect(page.script).not.toMatch(/<\/script|<!--/i);
  });

  it('has the styles of the ordinary page, and what hides it where the script runs', () => {
    expect(page.style).toMatch(/article\[data-plain\] ol\{[^}]*display:grid/);
    const hides = /\.([\w-]+) article\[data-plain\]\{display:none\}/.exec(page.style);
    expect(page.script).toContain(`"${hides?.[1]}"`);
  });

  it('is whole in an element of a file, whatever it has in its strings', () => {
    const code = insideScript('const a = "</script>", b = "<!--", c = /<\\/SCRIPT/;');
    expect(code).toBe('const a = "\\x3c/script>", b = "\\x3c!--", c = /<\\/SCRIPT/;');
    const run = new Function(`${code}; return [a, b, c.test('</SCRIPT')];`);
    expect(run()).toEqual(['</script>', '<!--', true]);
  });

  it('is no larger than it has to be', () => {
    expect(page.script.length).toBeLessThan(MOST.script);
    expect(page.style.length).toBeLessThan(MOST.style);
  });
});
