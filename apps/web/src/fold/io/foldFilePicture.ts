/**
 * What Fold's export window shows of the FOLD file: the finished model, and
 * the crease pattern it folds from. The file is a frame of each for every
 * state, and these are the last one's, drawn as the app draws them on paper.
 */
import { setPaperStyleField, type PaperStyle } from '../../lib/paper/paperStyle';
import { PAPER_STYLE_POLICIES, surfacePaperStyle } from '../../lib/paper/paperStyleResolve';
import { paperSceneToSvg } from '../../lib/paper/paperSvg';
import { foldStatePictureUrl } from '../canvas/foldStatePicture';
import { foldPlacedPictureUrl } from '../canvas/placed/foldPlacedPicture';
import { foldStepLandsAtTurnView } from '../document/foldSequenceDocument';
import { isPlacedFoldScene } from '../engine/foldEngineWire';
import type { FoldSession } from '../session/foldSession';
import { foldVideoPatternOf, type FoldVideoPatternState } from '../video/foldVideoPattern';
import { readFoldVideoState } from '../video/foldVideoSource';
import { askLanded, tipOf, withLandedPath } from './foldLandedPath';

/** Each as an SVG data URL. */
export interface FoldFilePicture {
  pattern: string;
  /** Null for paper with nothing to draw of it. */
  model: string | null;
}

/** How large each is on its page: with it, how heavy the pens are, which keep their widths. */
const PATTERN_MM = 85;
const MODEL_MM = 60;

export function foldFilePicture(session: FoldSession, style: PaperStyle): Promise<FoldFilePicture> {
  return withLandedPath(session, async (path) => {
    const state = await askLanded(session, tipOf(path), readFoldVideoState);
    const { scene } = state;
    return {
      pattern: patternUrl(state, style),
      model: isPlacedFoldScene(scene)
        ? foldPlacedPictureUrl(scene, style, foldStepLandsAtTurnView(path.steps.at(-1)), MODEL_MM)
        : foldStatePictureUrl(scene, style, undefined, undefined, MODEL_MM),
    };
  });
}

/** Every crease as what it is now: none of them is a step's instruction. */
function patternUrl(state: FoldVideoPatternState, style: PaperStyle): string {
  // The precreases too, as the file has them: a style that hides a model's still shows these.
  const inks = setPaperStyleField(style, 'auxCreases.visible', true);
  const { svg } = paperSceneToSvg(
    foldVideoPatternOf(state, state),
    surfacePaperStyle(inks, PAPER_STYLE_POLICIES.fold),
    { sheet: { mm: PATTERN_MM }, paddingMm: 0.5, background: null, keepHiddenFaces: false }
  );
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
