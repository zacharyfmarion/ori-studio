import { locatePleatFirst } from './pleat/pleatStep';
/**
 * What a fold along a line takes by default (owner request, 2026-10-13): the
 * topmost flap at the line as the front shows it — the flap that owns the
 * top row of the cross-section on the moving side — not every layer. Where
 * the line runs past flaps side by side, the top flap is the one where the
 * picks are (owner request, 2026-12-11: "default to selecting the part of
 * the infinite line that is best described by the axioms inputs"): the
 * stretch a free line, Axiom 1 or an existing crease lies along, the point
 * an axiom moves, or the point on the line it is drawn through
 * (`defaultFlapFocus`).
 *
 * The tools hold the default as a seed of its own (`FOLD_TOP_FLAP`), which
 * names no flap: which flap is on top is the section's to say, and a section
 * is a line's and a side's. So the section is asked as soon as the picks
 * locate the line, from the line and side they locate (`lineSectionProbe`;
 * once per line and side, plan D14 tier 2), and the seed is resolved against
 * it there (`useFoldLineSection`) before any step is built. The preview, the
 * chips pressed, the "n of m layers moving" line and the op committed all
 * read that one resolved seed: the top flap's, stored as any flaps seed is
 * (`{ scope: 'flaps', at }`), or every layer when the moving side is that one
 * flap, stored as it always was. Nothing new is stored.
 *
 * The folds that take the top flap are those that fold one flap over: a
 * valley, a mountain (the same flap, the top as the front shows it, folded
 * behind), a precrease of any extent, and a tuck, a plain fold slid under or
 * over a layer. A reverse fold, a crimp and a sink default to every layer
 * at the line (`seedForTool`). For a reverse fold, an Axiom 2 moving point
 * picks the visible flap on the folded model or its sheet material on the CP (`reverseMaterialSeed`),
 * and a free line or an Axiom 1 line every layer on the stretch drawn
 * between its two picks (`reverseSegmentSeed`). A pleat names its flap by
 * the middle of the line that folds second (`pleatMaterialPoint`).
 *
 * Pure: no React, no store, no engine.
 */
import type { FoldAxiom } from '../../lib/foldSentences';
import type { Point } from '../../lib/geometry';
import type { FoldModelLine, SheetPoint } from '../document/foldSequenceDocument';
import type {
  FoldAxiomCandidate,
  FoldCrossSection,
  FoldFlap,
  FoldScene,
  FoldSide,
} from '../engine/foldEngineWire';
import { modelLineOf } from '../canvas/foldCanvasGeometry';
import type { FoldPick, FoldPickIndex } from '../canvas/foldPicking';
import { topFlapOf, topFlapsAlong } from './crossSection';
import { isFoldKind, lineModeAxiom, type FoldToolId } from './foldToolCatalog';
import { lineModeInput } from './foldToolRegistry';
import { flapsHolding, pickedSheetPoint, pickedStretch } from './pickedFlaps';
import { locateAlongLine } from './foldStepBuilder';
import { reverseMaterialPoint } from './reverse/reverseMaterialSeed';
import { reverseDrawnSegment } from './reverse/reverseSegmentSeed';
import {
  FOLD_EVERY_LAYER,
  flapSeed,
  type FoldResolvedSeed,
  type FoldToolSeed,
  type FoldToolState,
} from './foldToolState';

/** Whether the tool folds one flap over, so takes the top flap by default; otherwise every layer. */
export function takesTopFlap(tool: FoldToolId): boolean {
  return isFoldKind(tool) || tool === 'tuck' || tool === 'pleat';
}

/**
 * The seed the tool asks for: the tools' own, but the default — the top
 * flap — is every layer for a fold that takes a whole point. Kept apart from
 * the tools' state, so moving along one line from a valley fold to a reverse
 * fold and back gives each its own default.
 */
export function seedForTool(tool: FoldToolId, seed: FoldToolSeed): FoldToolSeed {
  return seed.scope === 'top' && !takesTopFlap(tool) ? FOLD_EVERY_LAYER : seed;
}

/**
 * Where the picks put a fold that takes the top flap: the paper a point it
 * moves is on, and where they lie on the line. Either may be missing.
 */
export interface FoldFlapFocus {
  /** The sheet point of a point the fold moves: the flap holding it is the one meant. */
  material?: SheetPoint;
  /**
   * Where the picks lie on the line, in the folded pane's scene frame: the
   * stretch between two, or one point given twice.
   */
  along?: readonly [Point, Point];
}

/**
 * Each axiom's input slots (`AXIOM_SLOTS`' order) that say where the fold
 * is: the point it moves onto something, as drawn and with Swap; and the
 * point on the line it is drawn through. Axiom 1's two points are its
 * stretch (`pickedStretch`); Axiom 3 moves a line, which names no one paper.
 */
const AXIOM_FOCUS: Partial<
  Record<FoldAxiom, { moves?: number; movesSwapped?: number; through?: number }>
> = {
  // Swapped, the second point moves onto the first.
  2: { moves: 0, movesSwapped: 1 },
  4: { through: 0 },
  5: { moves: 1, through: 0 },
  6: { moves: 0 },
  7: { moves: 0 },
};

/**
 * Where the picks put a fold that takes the top flap (`FoldFlapFocus`), so
 * its default is the flap there rather than the first along the line:
 *
 * - a free line, Axiom 1 or an existing crease: the stretch they lie along;
 * - an axiom that moves a point onto something (2, 5, 6, 7): that point's
 *   paper. Swapped, the other side moves: Axiom 2's second point is the one
 *   that moves then, and the others move none of their points;
 * - the point on the line it is drawn through: Axiom 4's, and Axiom 5's
 *   pivot, read when the point it moves names no flap.
 *
 * Null when the picks say nothing of it: another tool, a pleat (which names
 * its flap by its own point), a fix's line, Axiom 3, or picks not all in.
 */
export function defaultFlapFocus(
  tools: Pick<FoldToolState, 'tool' | 'lineMode' | 'picks' | 'swapped' | 'override'>
): FoldFlapFocus | null {
  const { tool, lineMode, picks, swapped, override } = tools;
  if (!takesTopFlap(tool) || tool === 'pleat' || override) return null;
  const along = pickedStretch(lineMode, picks);
  if (along) return { along };
  const axiom = lineModeAxiom(lineMode);
  const slots = axiom === null ? undefined : AXIOM_FOCUS[axiom];
  if (!slots) return null;
  // The picks are in click order; the slots in the axiom's.
  const steps = lineModeInput(lineMode).steps;
  const picked = (slot: number | undefined): FoldPick | undefined =>
    slot === undefined ? undefined : picks[steps.findIndex((step) => step.slot === slot)];
  const material = pickedSheetPoint(picked(swapped ? slots.movesSwapped : slots.moves));
  const through = picked(slots.through);
  const at = through?.kind === 'point' ? through.scene : null;
  const focus: FoldFlapFocus = {
    ...(material ? { material } : {}),
    ...(at ? { along: [at, at] as const } : {}),
  };
  return focus.material || focus.along ? focus : null;
}

/**
 * The flaps the picks name (`defaultFlapFocus`): those holding the paper a
 * point it moves is on, or else the top flap of each stack where they lie
 * on the line (`topFlapsAlong`). None when they name none on the moving
 * side: a point on paper that stays, a stretch off the paper.
 */
function focusedFlaps(
  section: FoldCrossSection,
  focus: FoldFlapFocus | null,
  scene: FoldScene | null
): FoldFlap[] {
  if (!focus) return [];
  const held = focus.material && scene ? flapsHolding(scene, section, focus.material) : [];
  if (held.length > 0 || !focus.along) return held;
  const [a, b] = focus.along;
  return topFlapsAlong(section, a, b).flatMap((index) => section.flaps[index] ?? []);
}

/**
 * The top flap at the line as a seed: the one where the picks are
 * (`focus`, read with the state's scene), else the first along the line
 * (`topFlapOf`); or every layer when that is the only flap on the moving
 * side, or the section has none to name.
 */
export function topFlapSeed(
  section: FoldCrossSection,
  focus: FoldFlapFocus | null = null,
  scene: FoldScene | null = null
): FoldResolvedSeed {
  const named = focusedFlaps(section, focus, scene);
  if (named.length > 0) return flapSeed(named, section.flaps);
  const top = topFlapOf(section);
  const flap = top === null ? undefined : section.flaps[top];
  return flap ? flapSeed([flap], section.flaps) : FOLD_EVERY_LAYER;
}

/** A line and the side that moves, as a key: one section each. */
export function lineSideKeyOf(sceneLine: FoldModelLine, movingSign: 1 | -1): string {
  return `${sceneLine.n[0]},${sceneLine.n[1]},${sceneLine.d}:${movingSign}`;
}

/** The line the picks locate and the side that moves, as the cross-section is asked for them. */
export interface FoldLineSectionProbe {
  /** The line in the scene frame and the moving side, as `lineSideKeyOf` names them. */
  key: string;
  /** The line in the model frame, as the engine takes it (it snaps it as a fold would). */
  line: FoldModelLine;
  side: FoldSide;
}

/** What the probe reads of the tools: the tool, the picks and the choices of line and side. */
export type FoldLineSectionTools = Pick<
  FoldToolState,
  'tool' | 'lineMode' | 'picks' | 'swapped' | 'override'
> & { secondLineMode?: FoldToolState['secondLineMode'] };

/**
 * The line and side the picks locate, for a fold that takes the top flap,
 * a reverse fold naming a flap by its moving point, or a reverse fold drawn between
 * two picks: what its section is asked for, before any step is built.
 * Null when there is none to ask for: another tool; a fix's line folded in
 * place of the picks' (its section comes with its analysis); a line not yet
 * located, or refused before the engine is asked; or a bend being unfolded,
 * whose flap the step builder takes beside the bend (plan D3) — the top flap
 * hinged on it.
 *
 * The side is the one the step will fold: located as the step locates it,
 * with every layer, which names the same line and side as any seed. A
 * pleat's is its first fold's (`locatePleatFirst`): the mountain line toward
 * the valley line, or with Swap the valley line toward the mountain line, so
 * the layers offered are those the end beyond the mountain line carries.
 */
export function lineSectionProbe(
  tools: FoldLineSectionTools,
  index: FoldPickIndex,
  candidate: FoldAxiomCandidate | null,
  secondCandidate: FoldAxiomCandidate | null = null
): FoldLineSectionProbe | null {
  const { tool, lineMode, picks, swapped, override } = tools;
  if (
    (!takesTopFlap(tool) &&
      reverseMaterialPoint(tools) === null &&
      reverseDrawnSegment(tools) === null) ||
    override
  )
    return null;
  // A valley or mountain along a bend unfolds it; a precrease or a tuck never does.
  const unfolds = tool === 'valley' || tool === 'mountain';
  const intent = { lineMode, picks, candidate, swapped, seed: FOLD_EVERY_LAYER };
  const located =
    tool === 'pleat'
      ? locatePleatFirst(
          { ...intent, secondCandidate, secondLineMode: tools.secondLineMode ?? 'free' },
          index
        )
      : locateAlongLine(intent, index, unfolds);
  if ('status' in located || located.unfolding) return null;
  const { sceneLine, movingSign } = located;
  return {
    key: lineSideKeyOf(sceneLine, movingSign),
    // The view turns the model's line and side alike: the side is the same sign against either.
    line: modelLineOf(index.scene.view_transform, sceneLine),
    side: movingSign === 1 ? 'positive' : 'negative',
  };
}
