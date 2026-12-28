import { foldAngleInk } from '../foldAngle/foldAngleRamp';
import {
  lineColorName,
  SEG_ATTR_STRIDE,
  type CpGeometryTransport,
} from '../../engine/oristudioCpGeometry';
import {
  appendDirectionHintDash,
  hintColorName,
  isHinted,
  HINT_NONE,
} from '../foldAngle/directionHint';
import type { Rgba, StrokeGeometry } from '../renderer/types';
import { cpLayeredDrawOrder } from './cpDrawOrder';
import type { CpLineAppearance } from './cpLineStyle';
import type {
  CpAffineMatrix,
  CpDashPatterns,
  CpFoldAngleStyle,
  CpLineAppearanceFor,
  CpReplacedLines,
  CpSelectionStyle,
  CpTransformPreview,
} from './cpSnapshotToScene';

/**
 * What a build drew through its move preview's matrix: enough for
 * {@link cpPatchMovedStrokes} to redraw it through another matrix by rewriting
 * only these instances.
 */
export interface CpStrokeMoves {
  /** Each slot with an end the matrix moved. */
  slots: number[];
  /** The line painted in each of those slots. */
  lines: number[];
  /** Which of its ends moved: bit 0 its `a`, bit 1 its `b`. */
  ends: number[];
  /** Each hint overlay that repaints one of those slots... */
  overlays: number[];
  /** ...and the slot it repaints. */
  sources: number[];
}

/** What {@link cpGeometryStrokesToScene} builds, and what it can do to it afterwards. */
export interface CpStrokeScene {
  strokes: StrokeGeometry;
  moves: CpStrokeMoves;
  /**
   * Restyle, in place, the lines whose selected state differs between
   * `selected` and the set these strokes were last styled for: exactly as a
   * build given `selected`, with this build's selection colour and width, styles
   * them. Returns the slots it rewrote, or null, having written nothing, when
   * only a build can: when this one had no selection style, or when one of those
   * lines carries a direction hint, whose overlay shows only on a line that is
   * not selected and is packed after the creases with the others.
   */
  reselect(selected: ReadonlySet<number>): number[] | null;
}

/** The colour a fresh buffer holds: a slot drawn as nothing. */
const NO_COLOR: Rgba = [0, 0, 0, 0];

/**
 * Transport-driven mirror of {@link cpSnapshotToScene}: build GPU stroke geometry
 * for the crease lines straight from the compact {@link CpGeometryTransport}
 * instead of an array of segment objects.
 *
 * It reads endpoints from the flat `segEndpoints` buffer and the per-segment
 * color number from `segAttr`, so a dense pattern no longer allocates a segment
 * object (and two `Point`s) per crease on every frame. The output is
 * byte-identical to `cpSnapshotToScene` for the same document — the f64→f32
 * narrowing happens at the exact same point (assignment into the `Float32Array`),
 * and colors resolve through the same `appearanceFor` after mapping the color
 * number to its name. This equivalence is the Phase 2 parity gate.
 */
export function cpGeometryStrokesToScene(
  transport: CpGeometryTransport,
  appearanceFor: CpLineAppearanceFor,
  dashPatterns: CpDashPatterns,
  selection?: CpSelectionStyle,
  move?: CpTransformPreview,
  /** How a non-180 crease shows its angle. Omit to disable the treatment. */
  foldAngle?: CpFoldAngleStyle,
  replaced?: CpReplacedLines
): CpStrokeScene {
  const endpoints = transport.segEndpoints;
  const attr = transport.segAttr;
  const count = endpoints.length / 4;
  // Room for one hint overlay per hinted crease, appended after the creases.
  // An upper bound rather than the exact figure: whether a hint *shows* also
  // depends on the selection, the tool preview and the line style, none of which
  // are worth a second lookup here. `count` below is the total actually written.
  let hinted = 0;
  for (let i = 0; i < count; i++) {
    if (isHinted(attr[i * SEG_ATTR_STRIDE + 4] ?? HINT_NONE)) hinted++;
  }
  const total = count + hinted;
  const a = new Float32Array(total * 2);
  const b = new Float32Array(total * 2);
  const color = new Float32Array(total * 4);
  const widthMul = new Float32Array(total).fill(1);
  const dashSlot = new Float32Array(total);
  let overlays = 0;

  // Memoise appearance lookups by color number — a dense CP has thousands of
  // segments but only a handful of distinct assignments.
  const appearanceCache = new Map<number, CpLineAppearance>();
  const hintAppearanceCache = new Map<number, CpLineAppearance>();
  const appearanceOf = (colorNumber: number): CpLineAppearance => {
    let appearance = appearanceCache.get(colorNumber);
    if (!appearance) {
      appearance = appearanceFor(lineColorName(colorNumber));
      appearanceCache.set(colorNumber, appearance);
    }
    return appearance;
  };
  // See `cpSnapshotToScene`: line `order[slot]` paints into slot `slot`.
  const order = cpLayeredDrawOrder(
    count,
    (i) => appearanceOf(attr[i * SEG_ATTR_STRIDE]).layer ?? 0
  );

  const m = move?.matrix;
  // See `cpSnapshotToScene`: whole segments and individual endpoints ride the
  // same matrix, so the two sets are asked separately per end.
  const movedIds = move?.ids;
  const movedEnds = move?.endpoints;
  const heldEnds = move?.heldEndpoints;
  const moves: CpStrokeMoves = { slots: [], lines: [], ends: [], overlays: [], sources: [] };

  /**
   * Style line `i` into slot `slot` with `selected` as the selected set: every
   * style field of the slot, the ones a fresh buffer already holds included, so
   * restyling a slot leaves nothing of its old style behind. Returns the line's
   * own appearance when it is drawn in it, which is when it can carry a hint.
   */
  const styleLine = (
    slot: number,
    i: number,
    selected: ReadonlySet<number> | undefined
  ): CpLineAppearance | null => {
    let rgba = NO_COLOR;
    let width = 1;
    let dash = 0;
    let drawn: CpLineAppearance | null = null;
    // Before the selection branch: a replaced crease must vanish even when it is
    // also selected, which is exactly the case here — the tool's picked creases
    // render selected, and drawing both that and the preview over each other is
    // the muddiness this exists to remove.
    if (replaced !== undefined && replaced.has(i + 1)) {
      // Drawn as nothing.
    } else if (selection !== undefined && selected !== undefined && selected.has(i + 1)) {
      rgba = selection.color;
      width = selection.widthMul;
    } else {
      const appearance = appearanceOf(attr[i * SEG_ATTR_STRIDE]);
      // After the selection branch, so a hidden line that is picked still shows.
      if (appearance.hidden !== true) {
        // Applied after the colour-keyed cache: the crease's *direction* is what
        // the cache keys on, and its magnitude is per segment.
        rgba =
          foldAngle === undefined
            ? appearance.color
            : foldAngleInk(appearance.color, transport.segFoldMagnitude?.[i], foldAngle);
        dash = appearance.dashSlot;
        if (appearance.widthMul !== undefined) width = appearance.widthMul;
        drawn = appearance;
      }
    }
    color[slot * 4] = rgba[0];
    color[slot * 4 + 1] = rgba[1];
    color[slot * 4 + 2] = rgba[2];
    color[slot * 4 + 3] = rgba[3];
    widthMul[slot] = width;
    dashSlot[slot] = dash;
    return drawn;
  };

  for (let slot = 0; slot < count; slot++) {
    const i = order === null ? slot : order[slot];
    const e = i * 4;
    const movesWhole = movedIds !== undefined && movedIds.has(i + 1);
    let endsMoved = 0;
    if (
      m !== undefined &&
      (movesWhole || movedEnds?.has(i * 2) === true) &&
      heldEnds?.has(i * 2) !== true
    ) {
      writeMovedEnd(a, slot * 2, m, endpoints[e], endpoints[e + 1]);
      endsMoved |= 1;
    } else {
      a[slot * 2] = endpoints[e];
      a[slot * 2 + 1] = endpoints[e + 1];
    }
    if (
      m !== undefined &&
      (movesWhole || movedEnds?.has(i * 2 + 1) === true) &&
      heldEnds?.has(i * 2 + 1) !== true
    ) {
      writeMovedEnd(b, slot * 2, m, endpoints[e + 2], endpoints[e + 3]);
      endsMoved |= 2;
    } else {
      b[slot * 2] = endpoints[e + 2];
      b[slot * 2 + 1] = endpoints[e + 3];
    }
    if (endsMoved !== 0) {
      moves.slots.push(slot);
      moves.lines.push(i);
      moves.ends.push(endsMoved);
    }

    const appearance = styleLine(slot, i, selection?.selected);
    if (appearance === null) continue;

    // A hinted crease keeps the undecided grey and the undecided dash, and says
    // which way it leaned by taking that dash's alternate marks in its
    // direction's own full-strength colour — a second stroke, appended past the
    // creases so it lands over the marks it replaces. Per segment, and after the
    // cache, for the same reason the fold-angle ramp is: direction is what the
    // cache keys on, and which creases are hinted is not.
    const hint = attr[i * SEG_ATTR_STRIDE + 4] ?? HINT_NONE;
    const hintName = hintColorName(hint);
    if (hintName) {
      let directionAppearance = hintAppearanceCache.get(hint);
      if (!directionAppearance) {
        directionAppearance = appearanceFor(hintName);
        hintAppearanceCache.set(hint, directionAppearance);
      }
      const wrote = appendDirectionHintDash(
        { a, b, color, dashSlot },
        count + overlays,
        a[slot * 2],
        a[slot * 2 + 1],
        b[slot * 2],
        b[slot * 2 + 1],
        directionAppearance.color,
        appearance.color
      );
      if (wrote) {
        if (endsMoved !== 0) {
          moves.overlays.push(count + overlays);
          moves.sources.push(slot);
        }
        overlays++;
      }
    }
  }

  // The selected set the strokes are styled for, and where each line is painted:
  // what `reselect` needs, the second worked out only when it is first asked.
  let styledFor = selection?.selected;
  let slotOfLine: Int32Array | null = null;
  const reselect = (selected: ReadonlySet<number>): number[] | null => {
    if (selection === undefined || styledFor === undefined) return null;
    const lines: number[] = [];
    const leaving = (from: ReadonlySet<number>, to: ReadonlySet<number>) => {
      for (const id of from) {
        const i = id - 1;
        if (!to.has(id) && Number.isInteger(i) && i >= 0 && i < count) lines.push(i);
      }
    };
    leaving(styledFor, selected);
    leaving(selected, styledFor);
    for (const i of lines) {
      if (isHinted(attr[i * SEG_ATTR_STRIDE + 4] ?? HINT_NONE)) return null;
    }
    if (order !== null && slotOfLine === null) {
      slotOfLine = new Int32Array(count);
      for (let slot = 0; slot < count; slot++) slotOfLine[order[slot]] = slot;
    }
    const slots = lines.map((i) => (slotOfLine === null ? i : slotOfLine[i]));
    for (let k = 0; k < lines.length; k++) styleLine(slots[k], lines[k], selected);
    styledFor = selected;
    return slots;
  };

  return {
    strokes: { a, b, color, widthMul, count: count + overlays, dashPatterns, dashSlot },
    moves,
    reselect,
  };
}

/**
 * Redraw a move preview through `matrix`, in place: `strokes` comes out exactly
 * as {@link cpGeometryStrokesToScene} builds it with that matrix, provided it was
 * built by that function from the same transport and arguments but any matrix,
 * and `moves` is what that build reported.
 *
 * Only the ends a move carries depend on its matrix, and a hint overlay copies
 * the ends of the slot it repaints, so those are all this rewrites: the moving
 * lines rather than the whole pattern, for each pointer move of a drag.
 */
export function cpPatchMovedStrokes(
  strokes: StrokeGeometry,
  transport: CpGeometryTransport,
  moves: CpStrokeMoves,
  matrix: CpAffineMatrix
): void {
  const { a, b } = strokes;
  const endpoints = transport.segEndpoints;
  for (let k = 0; k < moves.slots.length; k++) {
    const slot = moves.slots[k];
    const e = moves.lines[k] * 4;
    const ends = moves.ends[k];
    if (ends & 1) writeMovedEnd(a, slot * 2, matrix, endpoints[e], endpoints[e + 1]);
    if (ends & 2) writeMovedEnd(b, slot * 2, matrix, endpoints[e + 2], endpoints[e + 3]);
  }
  for (let k = 0; k < moves.overlays.length; k++) {
    const at = moves.overlays[k] * 2;
    const from = moves.sources[k] * 2;
    a[at] = a[from];
    a[at + 1] = a[from + 1];
    b[at] = b[from];
    b[at + 1] = b[from + 1];
  }
}

/** One end through a move's matrix: the arithmetic of `applyAffine`, without the object. */
function writeMovedEnd(
  target: Float32Array,
  at: number,
  m: CpAffineMatrix,
  x: number,
  y: number
): void {
  target[at] = m[0] * x + m[1] * y + m[4];
  target[at + 1] = m[2] * x + m[3] * y + m[5];
}
