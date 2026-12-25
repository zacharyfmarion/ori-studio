/**
 * Which of a captured picture's aux lines its painters draw (`paintScene`),
 * for what reads the lines instead of painting them: where a mark snaps, and
 * which lines one hides. All of a crease pattern's; of a fold's, none where
 * the style hides them, and none too short to read as a line
 * (`figureDrawsLine`).
 *
 * Pure: no DOM, no store.
 */
import type { PaperScene } from '../../lib/paper/paperScene';
import { figureDrawsLine } from '../../lib/paper/paperSvg';
import { withWholeCreases } from '../../lib/paper/wholeCreases';
import type { DiagramStyle } from '../document/diagramDocument';
import { diagramScenePaintStyle } from './diagramPaperStyle';

/** What a style says of a picture's aux lines: all or none are drawn, or those long enough at this erode. */
export type AuxLinesDrawn = 'all' | 'none' | number;

/** What `style` says of a picture's aux lines, a crease pattern's when `pattern`; all are drawn when none is given. */
export function auxLinesDrawn(style: DiagramStyle | undefined, pattern: boolean): AuxLinesDrawn {
  if (!style) return 'all';
  const { auxCreases, erode } = diagramScenePaintStyle(style, pattern);
  if (!auxCreases.visible) return 'none';
  return pattern ? 'all' : erode;
}

/** Whether what `scene` draws in the aux pen at a place in its items is drawn. */
export function auxDrawnAt(scene: PaperScene, drawn: AuxLinesDrawn): (order: number) => boolean {
  if (typeof drawn !== 'number') return () => drawn === 'all';
  const { items, sheet } = withWholeCreases(scene);
  return (order) => {
    const item = items[order]!;
    return item.kind !== 'line' || figureDrawsLine(item, drawn * sheet, sheet);
  };
}
