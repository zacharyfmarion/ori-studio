/**
 * A step's crease pattern on a canvas of its own, drawn as the video draws it
 * beside the model (`fold/video/foldVideoPatternOverPaper.ts`).
 */
import { placeFoldVideoPattern } from '../../fold/video/foldVideoPatternOverPaper';
import type { PaperScene } from '../../lib/paper/paperScene';
import { ptToDevicePx } from '../../lib/paper/paperStyle';

/** The width, in CSS pixels, that a pattern's pens are as wide on as they are in print. */
const PRINT_WIDTH = 420;
const PENS = { thinnest: 0.55, thickest: 1.25 };
/** The room beside it, as a share of the canvas's width. */
const BESIDE = 0.07;

/** Whether any of its folds are ones that its step makes. */
export const hasOwnFolds = ({ items }: PaperScene) =>
  items.some((item) => item.kind === 'line' && item.role.startsWith('diagram-'));

/** `foot` is how much of the canvas's height is left free under it, in CSS pixels. */
export function drawCreasePattern(
  canvas: HTMLCanvasElement,
  pattern: PaperScene | null,
  { ratio, foot }: { ratio: number; foot: number }
): void {
  const { clientWidth, clientHeight } = canvas;
  canvas.width = Math.round(clientWidth * ratio);
  canvas.height = Math.round(clientHeight * ratio);
  const pen = canvas.getContext('2d');
  if (!pattern || !pen || canvas.width < 2) return;
  const beside = BESIDE * canvas.width;
  const box = {
    x: beside,
    y: beside,
    width: canvas.width - 2 * beside,
    height: canvas.height - foot * ratio - 2 * beside,
  };
  const wide = Math.min(PENS.thickest, Math.max(PENS.thinnest, clientWidth / PRINT_WIDTH));
  placeFoldVideoPattern(pattern, box, ptToDevicePx(wide, ratio)).draw(pen);
}
