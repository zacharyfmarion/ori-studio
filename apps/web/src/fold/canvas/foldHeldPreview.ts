import type { FoldToolPreview } from './useFoldToolPreview';

/**
 * A preview's answers, as the panes and the tool window show them: what
 * moves, the layers at the line, the fold's picture and what its arrows are
 * drawn from, the state it lands or why it does not, and a compound or vertex
 * fold's own description.
 */
export type FoldHeldAnswer = Pick<
  FoldToolPreview,
  | 'analysis'
  | 'section'
  | 'action'
  | 'arrowStep'
  | 'landed'
  | 'landedPlaced'
  | 'refused'
  | 'moverFix'
  | 'seedFix'
  | 'reverse'
  | 'crimp'
  | 'tuck'
  | 'vertex'
  | 'sink'
>;

/** `preview` with `held`'s answers in place of every one not in yet: still landing, so nothing to commit. */
function standingIn(preview: FoldToolPreview, held: FoldHeldAnswer): FoldToolPreview {
  return {
    ...preview,
    ...held,
    analysis: preview.analysis ?? held.analysis,
    section: preview.section ?? held.section,
    action: preview.action ?? held.action,
    landing: true,
  };
}

/**
 * The preview the panes and the tool window show: the tools' own, or —
 * while a new seed's step for the same line is still being worked out or
 * landing (`FoldToolPreview.held`) — the last answer in place of every one
 * not in yet. What moves and the fold's picture are the new step's as soon as
 * they are known; its arrows, the landed state, a refusal and a compound fold's
 * choices stay the last answer's until it has its own. Nothing goes and comes back
 * under the folder's click, and the window keeps its height: the chips stay
 * where they were pressed.
 *
 * It is still landing: there is nothing to commit until it has.
 */
export function foldShownPreview(preview: FoldToolPreview): FoldToolPreview {
  const { held } = preview;
  return held ? standingIn(preview, held) : preview;
}

/**
 * The preview the tool window shows: the shown preview (`foldShownPreview`),
 * and while a refused line's retake is answered (`FoldToolPreview.retaken`),
 * the refused line's answer in place of every one not in yet — its refusal
 * dimmed (`held`), its layers in their place — so the window keeps its
 * height under the click. The window's alone: the panes draw the new line,
 * and ink no refusal but its own.
 */
export function foldWindowShown(preview: FoldToolPreview): FoldToolPreview {
  const { retaken } = preview;
  return retaken ? { ...standingIn(preview, retaken), held: retaken } : preview;
}

/**
 * The refusal on show (`foldShownPreview`): the preview's own, the last
 * seed's held over while this one's answer is on its way, or a refused
 * line's while the retake that took its place is answered (`retaken`); null
 * when none is. What the folder sees decides what a click and Enter do: a
 * target takes the refused line's last click's place, and nothing commits
 * (`useFoldCanvasVerbs`), as the window's disabled commit says.
 */
export function foldRefusalOnShow(
  preview: Pick<FoldToolPreview, 'refused'> & { retaken?: Pick<FoldHeldAnswer, 'refused'> | null }
): FoldToolPreview['refused'] {
  return preview.refused ?? preview.retaken?.refused ?? null;
}
