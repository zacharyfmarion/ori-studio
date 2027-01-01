/**
 * The papers of a diagram at rest with their layers opened (`layerWays.ts`):
 * one copy of each for the painter, whose places change as its layers do.
 */
import type { LayerSpreadOptions, SpreadKind } from '../../cp-workspace/folded/foldedLayerSpread';
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import {
  layerMoves,
  LEAST_THICKNESS,
  panelAt,
  placeOnPanel,
  restingAt,
  STARTS,
  thicknessAt,
  wayOf,
  type HeldBy,
  type LayerWay,
  type RestingPaper,
} from './layerWays';
import type { RecordedLayers, SheetPlace } from './recordedDiagram';

/** How the layers of a paper at rest are to lie. */
export interface AskedLayers extends RestingPaper {
  way: LayerWay;
  /** As far apart as a slider has them, 0 to 1. */
  apart: number;
  heldBy: HeldBy;
  /** How the author of the step has them; null where they say nothing of it. */
  own: LayerSpreadOptions | null;
}

/** How a kind of spread starts on a paper: as its author has it where that is theirs, and else as the app does. */
export const startingWay = (kind: SpreadKind, asked: AskedLayers): LayerWay =>
  wayOf(asked.own?.kind === kind ? asked.own : STARTS[kind], asked, asked.heldBy);

/** How far a paper's layers are from closed to what is asked, and from that to what the next step asks. */
export interface Opening {
  asked: AskedLayers;
  /** The same paper as another step has its layers, and how far it is on the way there. */
  next: { asked: AskedLayers; share: number } | null;
  /** 1 once they are as far apart as they are to be. */
  open: number;
  /** How much the model is turned from its author's view (`turnedShare`). */
  turned: number;
}

interface Copy {
  from: FoldMovingPaper;
  paper: FoldMovingPaper;
  /** What its layers are now. */
  as: string;
}

/** As many as one frame asks for of one paper: its reader's and its author's, for each of the two steps it lies between. */
const MOST_KEPT = 4;

export class OpenedPapers {
  private readonly copies = new Map<RecordedLayers, Copy>();
  private readonly moves = new WeakMap<RecordedLayers, { key: string; moves: Float32Array }[]>();
  private readonly onPanels = new WeakMap<FoldMovingPaper, Map<number, SheetPlace>>();

  /** How far each vertex goes from where it lies. */
  movesOf(asked: AskedLayers): Float32Array {
    const { layers, rotation, way, apart } = asked;
    const held = way.kind === 'affine' ? asked.heldBy(way.keep) : null;
    const key = [way.kind, held, apart, ...way.pad, ...rotation].join();
    const kept = this.moves.get(layers) ?? [];
    const has = kept.find((one) => one.key === key);
    if (has) return has.moves;
    const moves = layerMoves(asked, way, apart, held);
    this.moves.set(layers, [{ key, moves }, ...kept.slice(0, MOST_KEPT - 1)]);
    return moves;
  }

  /** The same on the paper of the step beside it, which lies as this one does and can have other panels. */
  movesOn({ paper, atEnd, layers }: RestingPaper, asked: AskedLayers): Float32Array {
    if (paper === asked.paper) return this.movesOf(asked);
    const heldBy: HeldBy = (keep) => {
      const held = asked.heldBy(keep);
      return held === null ? null : panelAt(paper, this.placeOn(asked.paper, held));
    };
    return this.movesOf({ ...asked, paper, atEnd, layers, heldBy });
  }

  opened({ asked, next, open, turned }: Opening): FoldMovingPaper {
    const copy = this.copyOf(asked);
    const as = [nameOf(asked), next && [nameOf(next.asked), next.share], open, turned].join('|');
    if (copy.as === as) return copy.paper;
    copy.as = as;
    const share = next?.share ?? 0;
    const from = this.movesOf(asked);
    const to = next ? this.movesOn(asked, next.asked) : from;
    const { places } = copy.from;
    for (let k = 0; k < places.length; k += 1)
      copy.paper.places[k] = places[k]! + open * (from[k]! + share * (to[k]! - from[k]!));
    // Apart in depth too, but only for a model that is turned: seen as its author has it, it stays as they drew it.
    const { lift, up } = asked.layers;
    const ours = thicknessAt(asked.apart);
    const settled = ours + share * (thicknessAt((next?.asked ?? asked).apart) - ours);
    const thick = open * (LEAST_THICKNESS + turned * (settled - LEAST_THICKNESS));
    lift?.heights.forEach((height, v) => {
      copy.paper.places[3 * v + 2]! += up * thick * height;
    });
    return copy.paper;
  }

  /** What the layers of a copy are now, for what is worked out from it to tell whether it still holds. */
  asOf(paper: FoldMovingPaper): string | null {
    return [...this.copies.values()].find((copy) => copy.paper === paper)?.as ?? null;
  }

  /** Lets go of every copy but those made from these. */
  keep(layers: ReadonlySet<RecordedLayers>): void {
    for (const own of this.copies.keys()) if (!layers.has(own)) this.copies.delete(own);
  }

  papers(): FoldMovingPaper[] {
    return [...this.copies.values()].map(({ paper }) => paper);
  }

  private placeOn(paper: FoldMovingPaper, panel: number): SheetPlace {
    const known = this.onPanels.get(paper) ?? new Map<number, SheetPlace>();
    this.onPanels.set(paper, known);
    const place = known.get(panel) ?? placeOnPanel(paper, panel);
    known.set(panel, place);
    return place;
  }

  private copyOf({ layers, paper, atEnd }: AskedLayers): Copy {
    const has = this.copies.get(layers);
    if (has) return has;
    const from = restingAt(paper, atEnd);
    const copy = { from, paper: { ...from, places: from.places.slice() }, as: '' };
    this.copies.set(layers, copy);
    return copy;
  }
}

const nameOf = ({ way, apart, rotation }: AskedLayers) =>
  [way.kind, way.keep, ...way.pad, apart, ...rotation].join();
