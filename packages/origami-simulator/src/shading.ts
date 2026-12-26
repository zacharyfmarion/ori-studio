// The one flat-lighting formula every renderer shades paper with.
//
// It used to live three times — in the face fragment shader, in the SVG
// exporter and in the app's canvas-2D fallback — and three copies of five
// constants is three chances for the export to stop matching the screen. The
// GLSL builder injects the numbers from here and the two CPU paths call
// `shadeFor`, so a change to the band is a change everywhere at once.

/** Base brightness of a face lit edge-on: what is left with no diffuse term. */
export const SHADE_AMBIENT = 0.74;
/** How much a face facing the light gains on top of the ambient. */
export const SHADE_DIFFUSE = 0.3;
/**
 * A small lift for faces turned toward the eye, independent of the light, so a
 * sheet seen flat-on reads a shade lighter than one seen obliquely.
 */
export const SHADE_FACING = 0.04;
/** The darkest a face can be shaded, so the back of a fold never goes black. */
export const SHADE_MIN = 0.68;
/** The lightest, a touch over 1 so a face square to the light lifts, not just holds. */
export const SHADE_MAX = 1.08;

export type Vec3Like = readonly [number, number, number];

/**
 * How much of the band a light applies, read for the formula: a number held
 * to 0–1, and anything else the full band — what a light without a strength
 * has always shaded with.
 */
export function shadeStrength(strength: number | undefined): number {
  return typeof strength === 'number' && Number.isFinite(strength)
    ? Math.min(1, Math.max(0, strength))
    : 1;
}

/**
 * Shade factor for a face with this geometric normal, lit from `lightDir`, both
 * in view space (x right, y up, z toward the eye).
 *
 * The normal is that of the side showing ({@link shownNormal}), so a face is
 * shaded the same whichever side of the paper that is — the two-tone paper
 * colour is what tells the sides apart, not the light. Neither vector need be
 * unit length; a degenerate normal (a sliver triangle) shades 1, which is
 * "unlit", the same answer the SVG path has always given it.
 *
 * `strength` is the light's: how much of the band it applies. At 1, the
 * default, the band is as above; at 0 every face shades 1, as an unlit one;
 * between, every shade is pulled toward 1 in proportion, so a face turned
 * away from the light darkens less and one square to it lifts less, and the
 * light still reads as one light.
 */
export function shadeFor(normal: Vec3Like, lightDir: Vec3Like, strength = 1): number {
  const length = Math.hypot(normal[0], normal[1], normal[2]);
  if (length < 0.0001) return 1;
  const nx = normal[0] / length;
  const ny = normal[1] / length;
  const nz = normal[2] / length;
  const [lx, ly, lz] = lightDir;
  const lightLength = Math.hypot(lx, ly, lz) || 1;
  const diffuse = Math.max(0, (nx * lx + ny * ly + nz * lz) / lightLength);
  const band = Math.min(
    SHADE_MAX,
    Math.max(SHADE_MIN, SHADE_AMBIENT + diffuse * SHADE_DIFFUSE + nz * SHADE_FACING)
  );
  return 1 + shadeStrength(strength) * (band - 1);
}

/**
 * A triangle's normal, turned to the side of it that shows. `normal` is the
 * cross product of its corners in view space and `winding` their signed area on
 * screen, y up: the sign `gl_FrontFacing` reads.
 *
 * The screen decides, not the sign of the normal's depth. The eye is a point,
 * so away from the middle of the picture it still sees one side of paper that
 * stands exactly upright, where that depth is only rounding, and goes on seeing
 * it a little past upright, where the depth is negative.
 */
export function shownNormal(normal: Vec3Like, winding: number): Vec3Like {
  return winding < 0 ? [-normal[0], -normal[1], -normal[2]] : normal;
}

/**
 * Apply a shade factor to a 0..1 colour — the shader's `base * shade`, clamped
 * per channel the way the framebuffer clamps it.
 */
export function shadeColor(color: Vec3Like, shade: number): [number, number, number] {
  return [clampUnit(color[0] * shade), clampUnit(color[1] * shade), clampUnit(color[2] * shade)];
}

function clampUnit(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

/** A number as a GLSL float literal: `1` must read `1.0` or the compiler sees an int. */
function glslFloat(value: number): string {
  const text = String(value);
  return /[.eE]/.test(text) ? text : `${text}.0`;
}

/**
 * `shadeFor` as GLSL, for the face fragment shader to paste in. The constants
 * are the ones above, printed at build time, so the shader and {@link shadeFor}
 * cannot disagree about the band; the strength is the caller's uniform, held
 * to 0–1 as {@link shadeStrength} holds it. A normal from the screen's own
 * derivatives is the shown side's already, so nothing here turns it.
 */
export const SHADE_GLSL = `
float shadeFor(vec3 normal, vec3 lightDir, float strength){
  float diffuse = max(0.0, dot(normal, normalize(lightDir)));
  float band = clamp(${glslFloat(SHADE_AMBIENT)} + diffuse*${glslFloat(SHADE_DIFFUSE)} + normal.z*${glslFloat(SHADE_FACING)}, ${glslFloat(SHADE_MIN)}, ${glslFloat(SHADE_MAX)});
  return mix(1.0, band, clamp(strength, 0.0, 1.0));
}
`;
