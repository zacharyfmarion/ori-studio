/**
 * How deep in the folds a step's own marks go (`markDepth.ts`), read once the
 * import has laid them.
 *
 * While it lays them, a mark says which of its ends the fold takes behind and
 * how many layers lie over each (`behind`), and an arrow's `pocket` says what
 * paper its tip goes under where the faces at its tip would say it wrong: the
 * paper over the pocket a tuck's flap goes into, or the paper a mountain
 * arrow's loop tucks its head under. Those say where the fold takes the mark
 * under the paper; the Depths it is given are the ones that draw it there most
 * nearly.
 *
 * Pure. In picture units.
 */
import { arrowPolyline } from '../annotate/annotationHit';
import { isArrowKind, withUnder, type PicturePoint } from '../annotate/annotationModel';
import { piecesUnder, shareUnder, type HiddenStretch } from '../annotate/behindFlaps';
import { foldLineCrossing, nearestDepths } from '../annotate/markDepth';
import { CANVAS_SIZES, markDepths, underPaper, type MarkOnFolds } from '../annotate/markUnder';
import { pictureCover } from '../annotate/pictureFlaps';
import type { PictureLayers } from '../annotate/pictureGeometry';
import type { DiagramBehind, KnownDiagramAnnotation } from '../document/diagramDocument';
import { landsOffThePocket } from './foldTuckTail';

/** A step's mark as the import lays it. */
export interface FoldMark extends KnownDiagramAnnotation {
  /** The paper the arrow's tip goes under, a ring round each area of it. */
  pocket?: [number, number][][];
}

/** The step's marks as laid, each with its Depths on a picture with `layers`, and in front on one with none. */
export function withDepths(
  laid: readonly FoldMark[],
  layers: PictureLayers | null
): KnownDiagramAnnotation[] {
  return laid.map((mark) => {
    const { pocket: _pocket, ...plain } = mark;
    if (!mark.behind) return plain;
    const on = layers && { layers, marks: laid, ...CANVAS_SIZES };
    const depths = on && markDepths(mark, on);
    if (!depths) return withUnder(plain, {});
    return withUnder(plain, {
      ...nearestDepths(depths, takenUnder(mark, mark.behind, on)),
      // A mountain arrow looped round an edge goes out of sight there; every other is dotted.
      hidden: mark.kind === 'mountain-arrow' && mark.hook === true,
      ownPen: true,
    });
  });
}

/** Where the fold takes a mark under the paper, as shares of its line. */
function takenUnder(mark: FoldMark, behind: DiagramBehind, on: MarkOnFolds): HiddenStretch[] {
  const fromEnd = (ends: DiagramBehind) =>
    underPaper({ ...mark, behind: ends }, on)?.stretches ?? [];
  if (!isArrowKind(mark.kind)) return fromEnd(behind);
  const line = arrowPolyline(mark);
  const fold = foldLineShare(line);
  const stretches: HiddenStretch[] = [];
  // An end the fold takes under is under, however little of the line is; and one it leaves in front is in front,
  // though a face at the other end can reach all the way to it. A precrease leaves no paper at its tip to say.
  const tipInFront = !behind.to && mark.kind !== 'fold-unfold-arrow';
  if (behind.from) {
    const tail = fromEnd({ from: behind.from });
    stretches.push([0, 0], ...tail.map(([a, b]) => [a, b === 1 && tipInFront ? fold : b] as const));
  }
  if (behind.to) {
    const tip = tipUnder(mark, line, fold, on.layers) ?? fromEnd({ to: behind.to });
    // One that neither crosses its pocket nor stops at it goes under nothing.
    if (tip.length > 0 || !mark.pocket || !landsOffThePocket(mark.to, mark.pocket))
      stretches.push(
        ...tip.map(([a, b]) => [a === 0 && !behind.from ? fold : a, b] as const),
        [1, 1]
      );
  }
  return stretches;
}

/** Where an arrow's way to its tip is under the paper, when that is not the faces at its tip; null when it is. */
function tipUnder(
  { kind, hook, pocket }: FoldMark,
  line: readonly PicturePoint[],
  fold: number,
  { covers }: PictureLayers
): HiddenStretch[] | null {
  // Looped over its tip: behind the paper past the fold line, from where the loop comes back onto it.
  if (hook === 'tip') return sharesUnder(line, covers).filter(([, b]) => b > fold);
  if (!pocket) return null;
  const paper = pocket.map((ring) => pictureCover(ring, 0));
  if (kind !== 'mountain-arrow' || hook !== true) return sharesUnder(line, paper);
  // Looped round an edge, it starts on that paper too: only from its head back to where it goes under.
  const share = shareUnder([...line].reverse(), paper);
  return share > 0 ? [[1 - share, 1]] : null;
}

function sharesUnder(
  line: readonly PicturePoint[],
  paper: Parameters<typeof piecesUnder>[1]
): HiddenStretch[] {
  const { pieces, length } = piecesUnder(line, paper, { rims: true });
  return pieces.flatMap(({ start, end, under }): HiddenStretch[] =>
    under ? [[start / length, end / length]] : []
  );
}

/** How far along its line an arrow crosses the fold line, as a share of it; its middle where its ends meet. */
function foldLineShare(line: readonly PicturePoint[]): number {
  const length = line
    .slice(1)
    .reduce((sum, [x, y], i) => sum + Math.hypot(x - line[i]![0], y - line[i]![1]), 0);
  return length > 0 ? (foldLineCrossing(line) ?? length / 2) / length : 0.5;
}
