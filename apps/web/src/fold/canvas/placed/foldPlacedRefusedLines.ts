/**
 * Lines the engine would refuse, kept from lighting on a 3D state
 * (`implementation-plans/fold-3d-folds.md`, "Folding a 3D model", Picking the
 * line: "Lines the engine would refuse are not offered as snap lines. A line
 * across a standing flap that is joined along its whole edge never lights").
 *
 * - **Which lines.** Those whose pick is the fold line itself: Existing
 *   crease mode's creases, folds and crease marks, on the folded pane and the
 *   crease-pattern pane alike. An axiom's references are not its fold line,
 *   so nothing an axiom offers is judged.
 * - **How each is judged.** As the tools would build its fold with nothing
 *   else chosen: picked on the plane's face beside its middle, as the eye
 *   sees that face; with the layers the tools take by default (the top flap
 *   at the line, from the plane's section); the moving side either way. The
 *   engine's analysis judges it (`plane_analysis`: the plane's closure,
 *   drag-along, held paper, the departure rule), which reads neither the
 *   letter nor the angle, so its answer holds for both letters and every
 *   angle a later slider would give.
 * - **Refused** means refused both ways: by the tools (no paper on that
 *   side) or by the engine. A line one side of which folds is offered; a line
 *   picked anyway still previews as refused ("Held paper").
 *
 * Pure: no React, no store; the engine is asked through what the caller hands in.
 */
import type {
  FoldChoices,
  FoldModelLine,
  FoldPaperSide,
  SheetPoint,
} from '../../document/foldSequenceDocument';
import type {
  FoldCrossSection,
  FoldEngineOp,
  FoldEngineOutcome,
  FoldSide,
} from '../../engine/foldEngineWire';
import { buildFoldStep } from '../../tools/foldStepBuilder';
import type { FoldKind } from '../../tools/foldToolCatalog';
import {
  FOLD_EVERY_LAYER,
  type FoldResolvedSeed,
  type FoldToolSeed,
} from '../../tools/foldToolState';
import {
  defaultFlapFocus,
  lineSectionProbe,
  seedForTool,
  topFlapSeed,
} from '../../tools/topFlapSeed';
import { toPoint } from '../foldCanvasGeometry';
import type { FoldPickIndex, FoldSegmentPick } from '../foldPicking';
import type { FoldPlacedMap } from './foldPlacedMap';
import { foldPlacedPickStamp } from './foldPlacedPicking';

/**
 * How many lines of one plane are judged: each costs the engine up to two
 * sections and two analyses, and they queue ahead of the tool's own preview.
 * Past these, a line is offered unjudged.
 */
export const FOLD_JUDGED_LINES = 24;

/** What a judge asks the engine, as the tool's preview asks it; null where no answer came (the state left, an error). */
export interface FoldLineJudgeAsks {
  /** The plane's section along `line` on `side`: `section` null where the engine refuses it (every layer then moves). */
  section(
    on: SheetPoint,
    line: FoldModelLine,
    side: FoldSide,
    seen: FoldPaperSide
  ): Promise<{ section: FoldCrossSection | null } | null>;
  analyse(op: FoldEngineOp, choices?: FoldChoices): Promise<FoldEngineOutcome<unknown> | null>;
}

/** A line offered by its sheet ends, either way round: the same crease from either pane is one key. */
export function foldPlacedLineKey(pick: Pick<FoldSegmentPick, 'sheet' | 'creaseMark'>): string {
  const [a, b] = pick.sheet;
  const [p, q] = a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]) ? [a, b] : [b, a];
  return `${pick.creaseMark ? 'mark' : 'line'}:${p[0]},${p[1]};${q[0]},${q[1]}`;
}

/** The lines of a plane's index a click in Existing crease mode takes as its fold line, each once, up to {@link FOLD_JUDGED_LINES}. */
export function foldJudgedLines(index: FoldPickIndex): FoldSegmentPick[] {
  const lines: FoldSegmentPick[] = [];
  const keys = new Set<string>();
  for (const segment of [...index.folded.segments, ...index.creasePattern.segments]) {
    if (segment.segment === 'raw_edge') continue;
    const key = foldPlacedLineKey(segment);
    if (keys.has(key)) continue;
    keys.add(key);
    lines.push(segment);
    if (lines.length >= FOLD_JUDGED_LINES) break;
  }
  return lines;
}

/**
 * Whether the engine refuses the fold along `line` on `plane` both ways (see
 * the module notes): true refused, false offered, null not known (an answer
 * did not come, or the line cannot be picked on the plane).
 */
export async function foldJudgeLine(input: {
  line: FoldSegmentPick;
  index: FoldPickIndex;
  map: FoldPlacedMap;
  plane: number;
  tool: FoldKind;
  /** The tools' layers as chosen: the top flap unless another is. */
  seed: FoldToolSeed;
  asks: FoldLineJudgeAsks;
}): Promise<boolean | null> {
  const { line, index, map, plane, tool, asks } = input;
  const middle: SheetPoint = [
    (line.sheet[0][0] + line.sheet[1][0]) / 2,
    (line.sheet[0][1] + line.sheet[1][1]) / 2,
  ];
  const placed = foldPlacedPickStamp(map, 'crease-pattern', toPoint(middle), line, plane);
  if (!placed) return null;
  const picks = [{ ...line, placed }];
  const chosen = seedForTool(tool, input.seed);
  for (const swapped of [false, true]) {
    let seed: FoldResolvedSeed = FOLD_EVERY_LAYER;
    if (chosen.scope !== 'top') seed = chosen;
    else {
      // The top flap at the line where the crease is, as the tools read it (`useFoldLineSection`); none to read, every layer.
      const tools = { tool, lineMode: 'crease' as const, picks, swapped, override: null };
      const probe = lineSectionProbe(tools, index, null);
      if (probe) {
        const answer = await asks.section(placed.on, probe.line, probe.side, placed.seen);
        if (!answer) return null;
        seed = answer.section
          ? topFlapSeed(answer.section, defaultFlapFocus(tools), index.scene)
          : FOLD_EVERY_LAYER;
      }
    }
    const built = buildFoldStep(
      {
        kind: tool,
        precreaseDirection: 'valley',
        lineMode: 'crease',
        picks,
        candidate: null,
        swapped,
        seed,
      },
      index
    );
    if (built.status === 'unlocated') return null;
    if (built.status === 'refused') continue;
    const outcome = await asks.analyse(built.op, built.choices);
    if (!outcome) return null;
    if (outcome.status !== 'refused') return false;
  }
  return true;
}
