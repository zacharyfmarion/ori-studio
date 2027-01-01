/**
 * Every custom property the stylesheet reads must be one it defines.
 *
 * A `var()` naming a property that does not exist, with no fallback, makes the
 * whole declaration invalid at computed-value time — the browser drops it and
 * uses the inherited or initial value instead. Nothing is logged, and the rule
 * simply does not apply.
 *
 * The bug that motivated this: `.cp-diagnostic-hud` asked for
 * `width: min(420px, calc(100% - var(--space-8)))`, and the spacing scale stops
 * at `--space-6`. Both `width` and `max-width` were dropped, so the panel was
 * `width: auto` with `max-width: none` and the 420px cap had never once applied.
 * It went unnoticed for as long as it did because shrink-to-fit happened to look
 * reasonable — the in-flow rows made the box about as wide as the longest
 * message. Windowing the list moved the rows out of flow, they stopped
 * contributing intrinsic width, and the panel collapsed to the width of its
 * headline.
 *
 * Failing loudly here is cheap; the alternative is finding out through a layout
 * that looks slightly wrong in a way nobody can place.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// Vitest's root is `apps/web`. Resolved from there rather than from
// `import.meta.url`, which is not a file: URL once Vite has transformed this.
const THEME_CSS = resolve(process.cwd(), 'src/styles/theme.css');
const SRC = resolve(process.cwd(), 'src');

/** `--foo: value;` — a definition, not a use. */
const DEFINITION = /^\s*(--[\w-]+)\s*:/gmu;
/** `var(--foo)` or `var(--foo, fallback)`; the fallback makes it safe. */
const REFERENCE = /var\(\s*(--[\w-]+)\s*([,)])/gu;

/** Set on the element by Radix at runtime; a stylesheet never defines these. */
const RUNTIME_INJECTED = /^--radix-/u;

// Comments are prose, not declarations. One in `theme.css` names `--space-8` while
// explaining that it does not exist, which the scanner would otherwise report as the
// very bug the comment is describing.
const readRules = (path: string) => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//gu, '');

const definedIn = (css: string) => new Set([...css.matchAll(DEFINITION)].map((match) => match[1]!));

/**
 * Undefined tokens this check has found but not fixed, with the number of
 * declarations each one silently kills. Every entry is a real bug — a border,
 * a font or a shadow a rule asks for and never gets — but fixing them means
 * choosing values, which is a design decision rather than a typo correction,
 * and usually one for whoever owns that surface.
 *
 * The point of listing them is that the number is visible in a diff when it
 * changes. Lower one as it is fixed; delete the entry at zero. It works like
 * `OVERSIZED_PANELS` in `eslint.config.js`, including the part where a merge can
 * grow it: this list is repo-wide, so a branch that never touched `theme.css`
 * can still trip it after merging a branch that did.
 *
 * **If that is why you are here:** the offending token was almost certainly
 * introduced by the change you merged, not by yours. Add it with a one-line note
 * saying where it came from and what it breaks, and move on — or fix it, if the
 * right value is obvious.
 */
const KNOWN_MISSING: Record<string, number> = {
  // Was 2 until the shortcuts status line moved into the row it answers. The
  // rule that went with it asked for a `--border-muted` border, which means it
  // had been rendering with no border at all for as long as it existed — the
  // replacement uses no border and does not miss it.
  '--border-muted': 1,
  '--font-sans': 4,
  // `--shadow-soft` was here until the diagnostic HUD, its last reader, moved
  // into a module. It had never had the shadow it asked for; the move kept that
  // look and dropped the declaration rather than choosing a value for it.
  // `--surface-base` and `--surface-raised` were here until the three private
  // chip styles became one (now `Chip.module.css`). Both were named only by
  // that rule, so consolidating it removed the last reads: a chip's resting
  // background is now `transparent` (what it always rendered as) and its
  // pressed text `--bg-secondary` (which fixes grey-on-blue).
};

describe('theme.css custom properties', () => {
  it('defines every property it reads without a fallback', () => {
    const css = readRules(THEME_CSS);
    // Guard against the whole test passing vacuously on a wrong path or an
    // empty read — an assertion over nothing is worse than no assertion.
    expect(css.length, 'theme.css looks empty; check THEME_CSS').toBeGreaterThan(10_000);

    const defined = definedIn(css);
    const missing = new Map<string, number>();
    for (const match of css.matchAll(REFERENCE)) {
      const name = match[1];
      // `var(--x, fallback)` still renders when `--x` is absent, so it is not a
      // silent drop and not this test's business.
      if (!name || match[2] === ',' || defined.has(name)) continue;
      if (RUNTIME_INJECTED.test(name)) continue;
      missing.set(name, (missing.get(name) ?? 0) + 1);
    }

    expect(
      Object.fromEntries(missing),
      'a var() here names a property theme.css never defines, so every declaration ' +
        'using it is dropped by the browser and the rule silently does not apply — ' +
        'define the token, give the var() a fallback, or, if it arrived with a merge ' +
        'and is not yours to value, add it to KNOWN_MISSING with a note'
    ).toEqual(KNOWN_MISSING);
  });
});

/**
 * A CSS module reads the global tokens, and defines properties of its own only
 * for values that belong to its component (`docs/styling.md`, rule 6) — a
 * toolbar's padding, and the radius derived from it. So every `var()` in one has
 * to name a property `theme.css` or the module itself defines: the same silent
 * drop as above, one file away from where the value lives.
 *
 * The page that a diagram is exported as is a document by itself, in which there
 * is no `theme.css`: its tokens are those of its root.
 */
const PAGE = 'diagram/webPage/page/';
const PAGE_ROOT = `${PAGE}diagramPage.module.css`;

describe('CSS module custom properties', () => {
  it('reads only tokens, and properties the module defines', () => {
    const theme = definedIn(readRules(THEME_CSS));
    const page = definedIn(readRules(resolve(SRC, PAGE_ROOT)));

    const modules = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .map((path) => path.split(sep).join('/'))
      .filter((path) => path.endsWith('.module.css'));
    expect(modules, 'found no CSS module of the page; check SRC').toContain(PAGE_ROOT);

    const missing: string[] = [];
    for (const path of modules) {
      const css = readRules(resolve(SRC, path));
      const tokens = path.startsWith(PAGE) ? page : theme;
      const local = definedIn(css);
      for (const match of css.matchAll(REFERENCE)) {
        const name = match[1];
        if (!name || match[2] === ',' || RUNTIME_INJECTED.test(name)) continue;
        if (tokens.has(name) || local.has(name)) continue;
        missing.push(`${path}: ${name}`);
      }
    }

    expect(
      missing,
      'a CSS module reads a property neither theme.css nor the module defines, so the ' +
        'browser drops the declaration — declare it in theme.css (in both themes) if other ' +
        'components or a theme must agree on it, or in the module if it is the component’s own ' +
        `(for a module in ${PAGE}, ${PAGE_ROOT} is its theme.css)`
    ).toEqual([]);
  });
});
