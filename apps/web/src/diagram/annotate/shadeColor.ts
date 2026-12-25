/**
 * What a shade is painted with: one colour at one opacity over whatever it
 * lies on — no blend mode, which not every surface that paints a step draws
 * alike (the canvas, a card, a page, print, the PDF), and a translucent fill
 * every one of them does.
 *
 * Auto, a shade's colour until one is picked, is worked out from the diagram
 * style's two paper colours ({@link autoShadePaint}), so a change of paper
 * recolours it; a picked colour is laid as a highlighter is
 * ({@link pickedShadePaint}).
 *
 * Pure: no DOM, no store, no React.
 */

export interface ShadePaint {
  /** `#rrggbb`. */
  color: string;
  /** From 0 to 1. */
  opacity: number;
}

/** The paper a shade lies on: its two faces' colours, `#rrggbb`. */
export interface ShadePaper {
  front: string;
  back: string;
}

/** The strengths Auto tries, lightest first. */
const AUTO_OPACITIES = [
  0.1, 0.125, 0.15, 0.175, 0.2, 0.225, 0.25, 0.275, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6,
] as const;

/**
 * How far a shaded face stands from the face, in CIELAB ΔE: plainly toned,
 * as a quarter black tones a pale lavender — the grey the shade was asked
 * for in — and a fifth tones white.
 */
const SHADED_FROM_FACE = 16;

/**
 * How far a shaded face stands from the paper's other face, where the faces
 * themselves stand that far apart: never taken for it. White shaded on a
 * sheet whose back is grey goes on past the grey, so it reads as shade.
 */
const SHADED_FROM_OTHER = 12;

/** Below this lightness (CIELAB L*) a face is dark, and a shade lightens it: darker still, it would lose its lines. */
const DARK_FACE = 45;

/** Auto's colour where no strength of black or white tones the front: a quarter black. */
const FALLBACK: ShadePaint = { color: '#000000', opacity: 0.25 };

/**
 * The most a picked colour is laid at: a shade tones what it lies on, never
 * hides it, so a black picked prints a dark grey with the lines still on it.
 */
export const MAX_PICKED_OPACITY = 0.8;

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [1, 1, 1];

type Rgb = readonly [number, number, number];
type Lab = readonly [number, number, number];

/**
 * A shade's paint: `color` laid as a highlighter is, or — unsaid — Auto, from
 * `paper`.
 */
export function shadePaint(color: string | undefined, paper: ShadePaper): ShadePaint {
  return color === undefined ? autoShadePaint(paper) : pickedShadePaint(color);
}

/**
 * Auto: the lightest black (or, on dark paper, white) that tones each face
 * of `paper` plainly ({@link SHADED_FROM_FACE}) and leaves neither shaded
 * face to be taken for the other ({@link SHADED_FROM_OTHER}). One answer for
 * a style, so every surface tones a shade alike. Where no strength serves
 * both faces — white on black — the front's is taken.
 */
export function autoShadePaint(paper: ShadePaper): ShadePaint {
  const key = `${paper.front}|${paper.back}`;
  let paint = autoPaints.get(key);
  if (paint === undefined) {
    paint = findAutoPaint(paper);
    autoPaints.set(key, paint);
  }
  return paint;
}

/** Kept by the paper's two colours: a style has two, and every compile of a shade asks. */
const autoPaints = new Map<string, ShadePaint>();

function findAutoPaint(paper: ShadePaper): ShadePaint {
  const front = rgbOf(paper.front);
  const back = rgbOf(paper.back);
  const faces: readonly Rgb[] = sameRgb(front, back) ? [front] : [front, back];
  const dark = (face: Rgb) => labOf(face)[0] < DARK_FACE;
  const tones = (ink: Rgb, opacity: number, which: readonly number[]) =>
    which.every((index) => {
      const face = faces[index]!;
      const shaded = over(face, ink, opacity);
      if (deltaE(shaded, face) < SHADED_FROM_FACE) return false;
      const other = faces[1 - index];
      return (
        other === undefined ||
        deltaE(face, other) < SHADED_FROM_OTHER ||
        deltaE(shaded, other) >= SHADED_FROM_OTHER
      );
    });
  const search = (inks: readonly Rgb[], which: readonly number[]): ShadePaint | null => {
    for (const ink of inks) {
      for (const opacity of AUTO_OPACITIES) {
        if (tones(ink, opacity, which)) return { color: hexOf(ink), opacity };
      }
    }
    return null;
  };
  const both = faces.map((_, index) => index);
  return (
    search(faces.every(dark) ? [WHITE, BLACK] : [BLACK, WHITE], both) ??
    search(dark(front) ? [WHITE, BLACK] : [BLACK, WHITE], [0]) ??
    FALLBACK
  );
}

/**
 * A picked colour laid as a highlighter is: the most transparent tint that
 * gives exactly `color` on white paper — its darkest channel says how much,
 * so a grey is a black — and over any other colour, darkens it much as the
 * colour itself would. At most {@link MAX_PICKED_OPACITY}; white tones
 * nothing.
 */
export function pickedShadePaint(color: string): ShadePaint {
  const picked = rgbOf(color);
  const opacity = Math.min(MAX_PICKED_OPACITY, 1 - Math.min(...picked));
  if (!(opacity > 0)) return { color: '#ffffff', opacity: 0 };
  const ink = picked.map((channel) => Math.max(0, 1 - (1 - channel) / opacity)) as unknown as Rgb;
  return { color: hexOf(ink), opacity: Math.round(opacity * 1000) / 1000 };
}

/** What `paint` makes of `ground`, `#rrggbb`: a swatch of a shade on a face. */
export function shadedColor(ground: string, paint: ShadePaint): string {
  return hexOf(over(rgbOf(ground), rgbOf(paint.color), paint.opacity));
}

function over(ground: Rgb, ink: Rgb, opacity: number): Rgb {
  return [0, 1, 2].map(
    (channel) => opacity * ink[channel]! + (1 - opacity) * ground[channel]!
  ) as unknown as Rgb;
}

function sameRgb(a: Rgb, b: Rgb): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/** A `#rrggbb` (or `#rgb`) colour's channels, 0 to 1; black for one that does not read. */
function rgbOf(hex: string): Rgb {
  const digits = hex.trim().replace(/^#/, '');
  const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join('') : digits;
  if (!/^[0-9a-f]{6}$/i.test(full)) return BLACK;
  return [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16) / 255) as unknown as Rgb;
}

function hexOf(rgb: Rgb): string {
  return `#${rgb
    .map((channel) =>
      Math.round(Math.min(1, Math.max(0, channel)) * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;
}

/** CIELAB under D65, from sRGB. */
function labOf(rgb: Rgb): Lab {
  const [r, g, b] = rgb.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  ) as unknown as Rgb;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** How far apart two `#rrggbb` colours look: up to about 2 they pass for one, and black is 100 from white. */
export function colorsApart(a: string, b: string): number {
  return deltaE(rgbOf(a), rgbOf(b));
}

/** How far apart two colours look: the distance between them in CIELAB (ΔE 1976). */
function deltaE(a: Rgb, b: Rgb): number {
  const [p, q] = [labOf(a), labOf(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
