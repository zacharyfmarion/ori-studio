import { alongLine, lineThrough, sideOf, toPoint } from '../../fold/canvas/foldCanvasGeometry';
import {
  foldOpSteps,
  type FoldOp,
  type FoldRef,
  type FoldStepNode,
  type SheetPoint,
} from '../../fold/document/foldSequenceDocument';
import { foldStepTree, pathTo } from '../../fold/document/foldStepTree';
import { entirelyPrecreased } from '../../fold/sequence/foldCreaseCoverage';
import { sheetToScene, type FoldStateFrame } from '../../fold/sequence/foldStateFrame';

// The Fold engine's tolerance for picking the interior of a crease (State::crease_at).
const TOL = 1e-6;

/** The operation that first made the picked crease, including a mirrored operation inside a Repeat. */
function creaseMaker(
  steps: readonly FoldStepNode[],
  parent: string,
  madeAt: number
): FoldOp | undefined {
  let count = 0;
  for (const node of pathTo(foldStepTree(steps), parent) ?? []) {
    if (!node.op) return;
    const next = count + foldOpSteps(node.op);
    if (madeAt <= next)
      return node.op.kind === 'repeat' ? node.op.steps[madeAt - count - 1]?.op : node.op;
    count = next;
  }
}

/** Match Fold's crease pick on the sheet, excluding a shared endpoint. */
function creaseAt(before: FoldStateFrame, witness: SheetPoint) {
  const pick = toPoint(witness);
  for (const crease of before.creases.values()) {
    const line = lineThrough(crease.from, crease.to);
    if (!line || Math.abs(sideOf(line, pick)) > TOL) continue;
    const at = alongLine(line, pick);
    if (at > alongLine(line, crease.from) + TOL && at < alongLine(line, crease.to) - TOL)
      return crease;
  }
}

function landsOnLine(
  point: FoldRef | undefined,
  edge: FoldRef | undefined,
  before: FoldStateFrame,
  after: FoldStateFrame
): boolean {
  if (!point || point.kind === 'edge' || edge?.kind !== 'edge') return false;
  const start = sheetToScene(before, point.at);
  const landed = sheetToScene(after, point.at);
  const a = sheetToScene(before, edge.a);
  const b = sheetToScene(before, edge.b);
  if (
    !start ||
    !landed ||
    !a ||
    !b ||
    Math.hypot(start[0] - landed[0], start[1] - landed[1]) <= TOL
  )
    return false;
  const target = lineThrough(toPoint(a), toPoint(b));
  return target !== null && Math.abs(sideOf(target, toPoint(landed))) <= TOL;
}

/** A step as its picture is drawn and worded: its op as {@link constructedFoldOp} has it. */
export function diagramFoldConstruction(
  steps: readonly FoldStepNode[],
  node: FoldStepNode,
  before: FoldStateFrame | null,
  after: FoldStateFrame | null
): FoldStepNode {
  if (!before || !after || !node.parent || !node.op) return node;
  const op = constructedFoldOp(steps, node.parent, node.op, before, after);
  return op === node.op ? node : { ...node, op };
}

/**
 * The op of a step that follows `parent`, by the references it is drawn from:
 * an extension of an earlier crease can use its maker's if both points still
 * land on their lines, and any other is drawn from its own.
 */
export function constructedFoldOp(
  steps: readonly FoldStepNode[],
  parent: string,
  op: FoldOp,
  before: FoldStateFrame,
  after: FoldStateFrame
): FoldOp {
  if (op.kind !== 'refold' && op.kind !== 'valley' && op.kind !== 'mountain') return op;
  const witness = 'crease' in op ? op.crease : op.line.via === 'crease' ? op.line.at : null;
  if (!witness || entirelyPrecreased(before, after)) return op;
  const crease = creaseAt(before, witness);
  if (!crease?.made_at || crease.kind !== 'flat') return op;
  const maker = creaseMaker(steps, parent, crease.made_at);
  if (maker?.kind !== 'precrease' && maker?.kind !== 'valley' && maker?.kind !== 'mountain')
    return op;
  if (maker.line.via !== 'axiom' || maker.line.axiom !== 6) return op;
  const [p, first, q, second] = maker.line.inputs;
  if (!landsOnLine(p, first, before, after) || !landsOnLine(q, second, before, after)) return op;
  const fold = 'crease' in op ? { kind: op.direction, seed: op.seed, moving: op.moving } : op;
  return { ...fold, line: maker.line };
}
