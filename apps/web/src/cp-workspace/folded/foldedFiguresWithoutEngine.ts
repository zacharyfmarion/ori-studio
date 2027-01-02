import type { OristudioCpFoldedFigureEntry } from '../../engine/oristudioCpTypes';
import { foldedFigureSavesLiveSpreadScene } from './foldedFigureSpread';
import { foldedFiguresAtRest } from './foldedFiguresAtRest';
import { foldedFlatScenes } from './foldedFlatScenes';
import { foldedFigureSpreadScene } from './foldedFlatSpreadScene';

/** A list of folded figures, as the crash left each of them. */
export type WithoutFolds = (
  figures: readonly OristudioCpFoldedFigureEntry[]
) => OristudioCpFoldedFigureEntry[];

/**
 * What the folded figures are once the engine that folded them has crashed: as a
 * file reopens them, drawn as they were and holding no fold. A figure whose
 * layers are spread keeps the scene it was drawn from.
 *
 * A figure a press was working on is as it was before the press, whose own end
 * finds nothing left to put back. A placeholder a press added stays, for the
 * press to take away.
 *
 * Asked once for a crash, before the figures' handles are forgotten, and used on
 * every list that holds them: a figure two lists share stays one object, and one
 * with no fold to lose is itself, which tells a rehydrate it has been tried.
 */
export function foldedFiguresWithoutEngine(): WithoutFolds {
  const scenes = foldedFlatScenes();
  const known = new Map<OristudioCpFoldedFigureEntry, OristudioCpFoldedFigureEntry>();

  const withoutFold = (rested: OristudioCpFoldedFigureEntry): OristudioCpFoldedFigureEntry => {
    if (rested.handle === null) return rested;
    const scene = foldedFigureSavesLiveSpreadScene(rested)
      ? foldedFigureSpreadScene(rested, scenes)
      : null;
    return { ...rested, handle: null, ...(scene ? { spreadScene: scene } : {}) };
  };

  return (figures) =>
    figures.map((figure) => {
      // By what it was at rest, which is how a list kept from before the press has it.
      const [rested = figure] = foldedFiguresAtRest([figure]);
      const left = known.get(rested) ?? withoutFold(rested);
      known.set(rested, left);
      return left;
    });
}

const keepers = new Set<(without: WithoutFolds) => void>();

/** Whoever keeps folded figures outside the store is given each crash's, to let go of theirs. */
export function onFoldedFiguresLost(keeper: (without: WithoutFolds) => void): void {
  keepers.add(keeper);
}

export function announceFoldedFiguresLost(without: WithoutFolds): void {
  for (const keeper of keepers) keeper(without);
}
