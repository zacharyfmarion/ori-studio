import { useMemo } from 'react';
import { resolveCpLineColor } from '../../cp-workspace/adapters/cpLineColor';
import {
  resolveCpDiagnosticToneColors,
  type CpDiagnosticMarkerTone,
} from '../../cp-workspace/diagnostics/geometry';
import { readCssVarColor } from '../../cp-workspace/renderer/cssColor';
import type { Rgba } from '../../cp-workspace/renderer/types';
import { FOLD_AUX_LINE_COLOR, foldLetterLineColor } from './foldCreasePatternLines';
import type { FoldOverlayInks } from './foldPaneOverlays';

/** The theme colours the Fold canvas draws its tool feedback in, resolved against its element. */
export interface FoldCanvasInks {
  /** The moving set's tint, the picks and the hover. */
  accent: Rgba;
  /** A refused fold's faces. */
  danger: Rgba;
  /**
   * A face picked, as every surface picks one (`--face-pick`, violet in every
   * theme, never the accent): Collapse's paper held still, and its dot.
   */
  facePick: Rgba;
  overlay: FoldOverlayInks;
  /**
   * The canvas's ground, as `#rrggbb`: what a mark off the paper is inked
   * against. Hex, because the ground ink's contrast test (`wcagContrast`)
   * reads only hex, and an `rgb()` there reads as black.
   */
  ground: string;
  /**
   * Edit's crease inks, as the crease-pattern pane draws an instruction in
   * them (`foldLetterLineColor`, `FOLD_AUX_LINE_COLOR`): a mountain, a valley,
   * and a crease left open.
   */
  creases: { mountain: Rgba; valley: Rgba; open: Rgba };
  /**
   * The tones of Edit's foldability markers (`resolveCpDiagnosticToneColors`):
   * Collapse marks a vertex that does not fold flat as Edit's canvas does.
   */
  diagnostics: Record<CpDiagnosticMarkerTone, Rgba>;
}

const ACCENT_FALLBACK: Rgba = [0.33, 0.69, 0.64, 1];
const DANGER_FALLBACK: Rgba = [0.86, 0.33, 0.36, 1];
/** What `--face-pick` is when nothing has set it: the dark type's (`applyTheme`'s `FACE_PICK_COLORS`). */
const FACE_PICK_FALLBACK: Rgba = [0xa7 / 255, 0x8b / 255, 0xfa / 255, 1];
const GROUND_FALLBACK: Rgba = [0.07, 0.08, 0.09, 1];
/** One-dark's gold, as Edit's canvas falls back to, if the token somehow fails to resolve. */
const SELECTION_FALLBACK: Rgba = [0.898, 0.753, 0.482, 1];

const hex = ([r, g, b]: Rgba) =>
  `#${[r, g, b]
    .map((c) =>
      Math.round(Math.min(1, Math.max(0, c)) * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;

/**
 * The canvas's theme inks: the accent a theme gives what is picked and what
 * moves — drawn over the paper, never a paper colour (plan D11) — the danger
 * accent of a refused fold, the ground, Edit's crease inks and the tones of
 * its foldability markers. DOM-resolved,
 * so read again when `themeKey` changes; null until the canvas's element is
 * there to read them.
 */
export function useFoldCanvasInks(
  element: Element | null,
  themeKey: string
): FoldCanvasInks | null {
  return useMemo(() => {
    if (!element) return null;
    const accent = readCssVarColor(element, '--accent-primary', ACCENT_FALLBACK);
    const danger = readCssVarColor(element, '--status-danger', DANGER_FALLBACK);
    const facePick = readCssVarColor(element, '--face-pick', FACE_PICK_FALLBACK);
    const ground = readCssVarColor(element, '--bg-primary', GROUND_FALLBACK);
    // Edit's selection colour, which a theme keeps clear of the fold colours (themes/applyTheme).
    const selection = readCssVarColor(element, '--cp-selection', SELECTION_FALLBACK);
    const crease = (color: string) => resolveCpLineColor(color, 'mvf', element);
    return {
      accent,
      danger,
      facePick,
      overlay: { accent, mark: accent, outline: ground, selection },
      ground: hex(ground),
      creases: {
        mountain: crease(foldLetterLineColor('mountain')),
        valley: crease(foldLetterLineColor('valley')),
        open: crease(FOLD_AUX_LINE_COLOR),
      },
      diagnostics: resolveCpDiagnosticToneColors(element),
    };
    // The theme is read off the element: its key is what says it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [element, themeKey]);
}
