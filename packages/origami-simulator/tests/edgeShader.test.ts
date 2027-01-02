import { describe, expect, it } from 'vitest';
import {
  DASH_KINDS,
  EDGE_FRAG,
  EDGE_VERT,
  MAX_DASH_RUNS,
  SEEN_EDGE_FRAG,
  SEEN_EDGE_VERT,
} from '../src/webgl/meshRenderer.js';
import { EDGE_CODE } from '../src/edgeCodes.js';

/**
 * What the edge shader's source has to say for the JS around it to be right.
 * WebGL2 does not exist in Node, so this cannot compile it; the browser parity
 * bench (`npm run bench:gpu-parity`, headless Chromium) links it for real and
 * renders every fixture through it. This pins the agreements that a link would
 * not catch — an array sized for three kinds still links against a four-kind
 * upload, and silently drops the aux pattern.
 */
describe.each([
  ['paper in layers', EDGE_VERT, EDGE_FRAG],
  ['simulated paper', SEEN_EDGE_VERT, SEEN_EDGE_FRAG],
])('the edge shader source for %s', (_paper, EDGE_VERT, EDGE_FRAG) => {
  const runs = DASH_KINDS * MAX_DASH_RUNS;

  it('declares the dash arrays for every drawn kind in both stages', () => {
    for (const stage of [EDGE_VERT, EDGE_FRAG]) {
      expect(stage).toContain(`uniform float u_dashRuns[${runs}];`);
      expect(stage).toContain(`uniform int u_dashCount[${DASH_KINDS}];`);
    }
    expect(DASH_KINDS).toBe(EDGE_CODE.aux + 1);
  });

  // On a Mac each of those costs an index rewrite per draw: 0.3 s for a frame of a large fold.
  it('takes no flat value from the vertex stage', () => {
    expect(EDGE_VERT).toContain('out float v_assignment;');
    expect(EDGE_FRAG).toContain('in float v_assignment;');
    expect(`${EDGE_VERT}${EDGE_FRAG}`).not.toMatch(/^\s*flat /m);
  });

  it("places a drawn-on aux line's ends from their triangle's nodes", () => {
    expect(EDGE_VERT).toContain('uniform int u_virtualStart;');
    expect(EDGE_VERT).toContain('if (index < u_virtualStart) return nodePosition(index);');
    // Two texels per end, nodes then weights, as `virtualVertexTexels` packs them.
    expect(EDGE_VERT).toContain('int at = (index - u_virtualStart) * 2;');
    expect(EDGE_VERT).toContain('texelFetch(u_virtual, virtualTexel(at + 1), 0)');
  });

  it('reads the erode flags and distance the renderer uploads', () => {
    expect(EDGE_VERT).toContain('in float a_shrink;');
    expect(EDGE_VERT).toContain('uniform float u_erodePx;');
    // Both ends, by the bits `edgeBoundaryFlags` sets.
    expect(EDGE_VERT).toContain('(shrink & 1) != 0');
    expect(EDGE_VERT).toContain('(shrink & 2) != 0');
  });

  it('measures the crease a ribbon is a piece of, not the ribbon', () => {
    // `auxEdgeInk` in GLSL: the same length, the same two ends, the same floor.
    expect(EDGE_VERT).toContain('in float a_before;');
    expect(EDGE_VERT).toContain('in float a_after;');
    expect(EDGE_VERT).toContain('float crease = len * (1.0 + a_before + a_after);');
    expect(EDGE_VERT).toContain('uniform float u_minAuxPx;');
    expect(EDGE_VERT).toContain(
      'crease - u_erodePx * (float(shrinkA) + float(shrinkB)) < u_minAuxPx'
    );
    expect(EDGE_VERT).toContain('u_erodePx >= crease * 0.5');
  });

  it('clips a hidden aux ribbon in the vertex stage and inks a shown one in its pen', () => {
    expect(EDGE_VERT).toContain(`assignment == ${EDGE_CODE.aux} && u_showAux < 0.5`);
    expect(EDGE_FRAG).toContain(`assignment == ${EDGE_CODE.aux}`);
    expect(EDGE_FRAG).toContain('uniform vec3 u_auxColor;');
  });

  it('sizes and fades every drawn kind by its own entry, indexed by assignment', () => {
    // Re-pinned: one width for border, mountain and valley and a second for
    // aux became one entry per kind. An array sized for fewer kinds would
    // still link, and draw the last kinds at whatever lies past its end.
    expect(EDGE_VERT).toContain(`uniform float u_halfWidthPx[${DASH_KINDS}];`);
    expect(EDGE_VERT).toContain('u_halfWidthPx[assignment]');
    expect(EDGE_FRAG).toContain(`uniform float u_creaseAlpha[${DASH_KINDS}];`);
    expect(EDGE_FRAG).toContain('u_creaseAlpha[assignment]');
  });

  it('draws a fold short of the angle in the aux pen before the aux clip hides it', () => {
    // `foldEdgesInFrame`: the fold takes the aux code, and with it the aux
    // pen's width, colour, dash and alpha, and the aux switch.
    expect(EDGE_VERT).toContain('in float a_fold;');
    expect(EDGE_VERT).toContain('uniform float u_foldsByAngle;');
    const demoted = EDGE_VERT.indexOf('!foldedPast(int(a_fold + 0.5))');
    const clipped = EDGE_VERT.indexOf(`assignment == ${EDGE_CODE.aux} && u_showAux < 0.5`);
    expect(demoted).toBeGreaterThan(0);
    expect(demoted).toBeLessThan(clipped);
    // The fragment stage's pen is the code as the fold left it.
    const passed = EDGE_VERT.indexOf('v_assignment = float(assignment);');
    expect(EDGE_VERT.indexOf(`if (bent) assignment = ${EDGE_CODE.aux};`)).toBeLessThan(passed);
    expect(passed).toBeLessThan(clipped);
  });

  it('keeps a fold short of the angle to both its ends, as foldEdgesInFrame does', () => {
    // Its shrink is the fold's own, and only an aux crease's ends ask the outline.
    expect(EDGE_VERT).toContain(`if (bent) assignment = ${EDGE_CODE.aux};`);
    expect(EDGE_VERT).not.toMatch(/shrink\s*=\s*3/);
    expect(EDGE_VERT).toContain(`if (byAngle && !bent && assignment == ${EDGE_CODE.aux}){`);
  });

  it('measures a fold as foldedPast does, and keeps an end only where the outline holds it', () => {
    // The JS test, statement for statement.
    expect(EDGE_VERT).toContain('if (quad.z < 0.0 || quad.w < 0.0) return true;');
    expect(EDGE_VERT).toContain('if (!(scale > 0.0)) return true;');
    expect(EDGE_VERT).toContain('return -dot(n1, n2) < u_foldCos * scale;');
    // A vertex's row: list start, count, and whether it is always on the outline.
    expect(EDGE_VERT).toContain('vec4 entry = foldRow(u_foldVertexRow + vertex);');
    expect(EDGE_VERT).toContain('if (entry.z > 0.5) return true;');
    // An aux crease's end, not its piece's, is what the outline holds or not.
    expect(EDGE_VERT).toContain('(shrink & 1) != 0 && !onOutline(int(a_endA + 0.5))');
    expect(EDGE_VERT).toContain('(shrink & 2) != 0 && !onOutline(int(a_endB + 0.5))');
  });

  it('measures a fold short of the angle as an aux crease, by its fold, and never erodes it', () => {
    // The pen and the hide clip read the frame's code, so a bent fold goes
    // with the aux creases from the first line that asks.
    expect(EDGE_VERT).toContain(`if (bent) assignment = ${EDGE_CODE.aux};`);
    // Its crease is its fold (`foldRuns`), measured by the shortest-aux test…
    expect(EDGE_VERT).toContain('float crease = len * (1.0 + a_before + a_after);');
    // …and the frame's outline is asked only about an aux crease's ends.
    expect(EDGE_VERT).toContain(`if (byAngle && !bent && assignment == ${EDGE_CODE.aux}){`);
  });

  it('centres the dash on the eroded segment, as the painter does', () => {
    // `erodeSegment` runs before `centredDashOffset` in the painter, so the
    // phase is a function of the length that is actually drawn.
    expect(EDGE_VERT).toContain('dashPhase(assignment, erodedLen)');
  });
});
