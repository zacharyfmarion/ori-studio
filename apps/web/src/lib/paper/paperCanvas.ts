/**
 * The painter on a canvas, for a worker, which can draw no SVG: the ink of a
 * {@link PaperScene} (`paperSceneInk`), drawn as the page (`paperSvg.ts`)
 * writes it.
 */
import type { PaperScene } from './paperScene';
import type { PaperStyle } from './paperStyle';
import { paperSceneInk, type PaperInk, type PaperSvgBodyOptions } from './paperSvg';

/** What a scene is drawn with. */
export type PaperCanvasContext = Pick<
  OffscreenCanvasRenderingContext2D,
  | 'arc'
  | 'beginPath'
  | 'closePath'
  | 'fill'
  | 'fillStyle'
  | 'lineCap'
  | 'lineDashOffset'
  | 'lineJoin'
  | 'lineTo'
  | 'lineWidth'
  | 'moveTo'
  | 'setLineDash'
  | 'stroke'
  | 'strokeStyle'
>;

/** Draws a scene over what the canvas has. Throws at markup, which is SVG: a step's crease pattern has none. */
export function drawPaperScene(
  context: PaperCanvasContext,
  scene: PaperScene,
  style: PaperStyle,
  options: Omit<PaperSvgBodyOptions, 'keepHiddenFaces'>
): void {
  // As on the page: a sliver's corner would spike.
  context.lineJoin = 'round';
  for (const { inks } of paperSceneInk(scene, style, { ...options, keepHiddenFaces: false }))
    for (const ink of inks) drawInk(context, ink);
}

function drawInk(context: PaperCanvasContext, ink: PaperInk): void {
  context.beginPath();
  switch (ink.kind) {
    case 'face':
      for (const ring of ink.rings) {
        ring.forEach(([x, y], k) => (k === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
        context.closePath();
      }
      context.fillStyle = ink.fill;
      context.fill(ink.rings.length > 1 ? 'evenodd' : 'nonzero');
      stroke(context, { color: ink.stroke, width: ink.width, cap: 'butt', dash: null });
      return;
    case 'line':
      context.moveTo(...ink.from);
      context.lineTo(...ink.to);
      stroke(context, ink);
      return;
    case 'dot':
      context.arc(...ink.at, ink.radius, 0, 2 * Math.PI);
      context.fillStyle = ink.color;
      context.fill();
      return;
    case 'markup':
      throw new Error('Markup is SVG: a canvas cannot draw it.');
  }
}

type Stroke = Omit<Extract<PaperInk, { kind: 'line' }>, 'kind' | 'from' | 'to'>;

function stroke(context: PaperCanvasContext, { color, width, cap, dash }: Stroke): void {
  context.strokeStyle = color;
  context.lineWidth = width;
  context.lineCap = cap;
  context.setLineDash(dash?.runs ?? []);
  context.lineDashOffset = dash?.offset ?? 0;
  context.stroke();
}
