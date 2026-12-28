import { mixHexColors } from '../lib/rgbColor';
import { applyThemeVariables } from './applyThemeVariables';
import { paperBackFor } from './paperBack';
import { FOLD_UNASSIGNED, referencesCreaseAlpha } from './referencesInk';
import { textOnFill, textReadableOn } from './textOnFill';
import type { ThemeTokens, TreeMakerTheme } from './types';
import { tokenToCssVar } from './types';

/**
 * Tokens every theme must define, which is every one except the optional
 * `selection.cp`. Naming them structurally rather than as `keyof ThemeTokens`
 * keeps this map's values `string` — an optional token would widen them to
 * `string | undefined` and there is nothing sensible to set a CSS variable to in
 * that case. Anything optional belongs in `applyTreeMakerDerivedTokens`, where it
 * can state its own fallback.
 */
type RequiredThemeToken = {
  [K in keyof ThemeTokens]-?: undefined extends ThemeTokens[K] ? never : K;
}[keyof ThemeTokens];

const TOKEN_VARIABLE_MAP: Array<[RequiredThemeToken, string]> = [
  ['bg.primary', '--bg-primary'],
  ['bg.secondary', '--bg-secondary'],
  ['bg.tertiary', '--bg-tertiary'],
  ['bg.tertiary', '--bg-elevated'],
  ['bg.surface', '--bg-surface'],
  ['bg.canvas', '--bg-canvas'],
  ['bg.canvasGrid', '--bg-canvas-grid'],
  ['text.primary', '--text-primary'],
  ['text.secondary', '--text-secondary'],
  ['text.muted', '--text-tertiary'],
  ['text.muted', '--text-muted'],
  ['text.inverse', '--text-inverse'],
  ['accent.primary', '--accent-primary'],
  ['accent.hover', '--accent-hover'],
  ['border.default', '--border-default'],
  ['border.active', '--border-strong'],
  ['status.success', '--status-success'],
  ['status.danger', '--status-danger'],
  ['port.color', '--accent-secondary'],
  ['port.color', '--status-warning'],
  ['port.image', '--accent-tertiary'],
  ['port.image', '--status-info'],
  ['shadow.overlay', '--shadow-overlay'],
  ['shadow.contextMenu', '--shadow-context-menu'],
];

const MOUNTAIN_VALLEY_COLORS = {
  dark: {
    mountain: '#ff4d5d',
    valley: '#60a5fa',
    // Oriedita CYAN_3 auxiliary/flat crease color.
    aux: '#64c8c8',
  },
  light: {
    mountain: '#d91f3a',
    valley: '#2563eb',
    aux: '#2f9c9c',
  },
} as const;

/**
 * The References workspace's two highlight colours: the references a step uses
 * (`input`) and the crease it makes (`new`). Neither may be a crease hue —
 * every hue the palette gives a crease (red, blue, cyan, orange, magenta,
 * green, yellow, purple, teal) is spoken for, and `--cp-selection` is a theme's
 * gold — so these sit in the two gaps the wheel has left: a lime at ~83°
 * (35° from yellow, 59° from green) and a pink at ~323° (31° from magenta, 32°
 * from mountain red), each ≥ 28° from every fold hue, which is the distance
 * `selectionColor.test.ts` holds selections to. Light variants are the same
 * hues darkened to read on a light canvas.
 */
export const REFERENCE_COLORS = {
  dark: { input: '#f25ab8', new: '#a3e635' },
  light: { input: '#c91d87', new: '#4d7c0f' },
} as const;

/**
 * The Layer order dialog's face picks (`--face-pick`): a picked, pointed-at
 * or pressed row's face, tinted and ringed on its panes (D20 of
 * `implementation-plans/layer-order-dialog.md`). Fixed per dark or light type,
 * as the References colours are, and never a theme's: the accent was danger
 * pink in Horizon and valley blue in One Dark. A violet held clear of the
 * valley blue and every preset's danger, and legible on every canvas, which
 * `facePickColor.test.ts` holds it to. The one hue it shares is the crease
 * palette's purple, which only an auxiliary line has, and a fill inside a
 * face does not read as a line.
 */
export const FACE_PICK_COLORS = { dark: '#a78bfa', light: '#6d28d9' } as const;

function colorMix(color: string, amount: number): string {
  return `color-mix(in srgb, ${color} ${amount}%, transparent)`;
}

/**
 * Oriedita's `GREY_10` (`#A2A2A2`) — the black-and-white line style's valley — is
 * its black ink washed out over white paper: exactly black at 36.5%. Reproduce
 * that *relationship* against the theme's own ink and canvas rather than the
 * literal colour, so the style stays legible whichever way the theme runs.
 */
const MONOCHROME_VALLEY_INK_RATIO = 0.365;

function applyTreeMakerDerivedTokens(
  theme: TreeMakerTheme,
  setVar: (name: string, value: string) => void
) {
  const { colors } = theme;
  const isLight = theme.type === 'light';

  setVar('--border-subtle', colorMix(colors['border.default'], isLight ? 72 : 48));
  setVar('--overlay-dim', colors['shadow.overlay']);
  setVar('--bg-paper', isLight ? '#fffdf7' : '#f2f0e7');
  setVar('--paper-shadow', colorMix(colors['text.primary'], isLight ? 18 : 28));
  setVar('--paper-stroke', colorMix(colors['text.primary'], isLight ? 70 : 62));
  // The paper's other face — the origami house's legend, held to a step a light
  // theme would read at. See `paperBack.ts`; it is the one `--fold-*`-adjacent
  // token whose right answer is not the same arithmetic in both branches.
  setVar('--paper-back', paperBackFor(colors['bg.primary'], colors['text.primary']));

  setVar('--tree-edge', colors['text.primary']);
  setVar('--tree-node', colors['bg.tertiary']);
  setVar('--tree-node-stroke', isLight ? colors['bg.primary'] : colors['text.inverse']);
  setVar('--tree-label', colors['text.primary']);
  setVar(
    '--tree-label-stroke',
    isLight ? colorMix(colors['bg.primary'], 86) : colorMix(colors['bg.secondary'], 82)
  );

  setVar('--fold-mountain', MOUNTAIN_VALLEY_COLORS[theme.type].mountain);
  setVar('--fold-valley', MOUNTAIN_VALLEY_COLORS[theme.type].valley);
  setVar('--fold-flat', MOUNTAIN_VALLEY_COLORS[theme.type].aux);
  setVar('--fold-unassigned', FOLD_UNASSIGNED);
  // What the References workspace draws its context at — an earlier crease's
  // grey — held to the light theme's step off the ground rather than to one
  // alpha. See `referencesInk.ts`. Against the ground here, because `:root`
  // has no paper; the workspace re-sets it against the paper style's sheet
  // (`usePaperStyleTokens`).
  const ground = colors['bg.primary'];
  setVar('--references-crease-alpha', referencesCreaseAlpha(ground, FOLD_UNASSIGNED).toFixed(3));
  setVar('--fold-border', colors['text.primary']);
  // The theme's own accent, unless that accent is confusable with a fold colour —
  // red is mountain, blue is valley, and a selected crease is painted this outright,
  // so either would be read as its assignment. See `selection.cp` in themes/types.
  setVar('--cp-selection', colors['selection.cp'] ?? colors['accent.primary']);
  setVar('--cp-reference-input', REFERENCE_COLORS[theme.type].input);
  setVar('--cp-reference-new', REFERENCE_COLORS[theme.type].new);
  setVar('--face-pick', FACE_PICK_COLORS[theme.type]);
  setVar(
    '--fold-monochrome-valley',
    mixHexColors(colors['text.primary'], colors['bg.canvas'], MONOCHROME_VALLEY_INK_RATIO)
  );
  setVar('--fold-ridge', colors['status.danger']);
  setVar('--fold-hinge', colors['port.image']);
  setVar('--fold-pseudohinge', colors['port.bool']);
  setVar('--fold-gusset', colorMix(colors['text.primary'], 70));

  // Text on a solid fill: a menu row highlighted on the accent, a destructive
  // one on danger. See `textOnFill.ts`.
  setVar('--text-on-accent', textOnFill(colors['accent.primary'], colors['bg.primary']));
  setVar('--text-on-danger', textOnFill(colors['status.danger'], colors['bg.primary']));
  // Words that must be read on the elevated surface (a dialog's foot): the
  // theme's primary text, unless it reads under AA there. See `textOnFill.ts`.
  setVar('--text-on-elevated', textReadableOn(colors['text.primary'], colors['bg.tertiary']));

  setVar('--domain-overlay-bg', colorMix(colors['bg.primary'], isLight ? 88 : 82));
  setVar('--domain-danger-border', colorMix(colors['status.danger'], 64));
  setVar('--leaf-radius-fill', colorMix(colors['port.image'], isLight ? 16 : 13));
  setVar('--leaf-radius-stroke', colorMix(colors['port.image'], isLight ? 50 : 48));
}

/**
 * Every custom property {@link applyTheme} sets, in the order it sets them (a later
 * entry for the same name wins, exactly as repeated `setProperty` calls do).
 */
export function themeCssVariables(theme: TreeMakerTheme): Array<[string, string]> {
  const variables: Array<[string, string]> = [];
  const setVar = (name: string, value: string) => {
    variables.push([name, value]);
  };
  for (const [token, value] of Object.entries(theme.colors)) {
    setVar(tokenToCssVar(token), value);
  }
  for (const [token, variable] of TOKEN_VARIABLE_MAP) {
    setVar(variable, theme.colors[token]);
  }
  applyTreeMakerDerivedTokens(theme, setVar);
  return variables;
}

export function applyTheme(theme: TreeMakerTheme): void {
  if (typeof document === 'undefined') return;
  applyThemeVariables(document.documentElement, theme, themeCssVariables(theme));
}
