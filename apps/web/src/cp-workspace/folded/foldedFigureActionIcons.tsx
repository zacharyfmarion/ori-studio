import type { ReactNode } from 'react';
import {
  Axis3d,
  ChevronFirst,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileDown,
  Focus,
  Layers,
  OctagonAlert,
  Paintbrush,
  Pin,
  RefreshCw,
  RotateCcwSquare,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import type { FoldedFigureActionIcon } from './foldedFigureActions';

/**
 * Icon for a folded-figure action, shared by the floating toolbar and the
 * right-click menu so the two surfaces stay visually identical.
 *
 * `foldedFigureActions` names icons rather than importing them so it can stay
 * JSX-free and directly unit-testable; this is where names become elements.
 */
export function foldedFigureActionIconNode(
  icon: FoldedFigureActionIcon,
  size = 14
): ReactNode {
  switch (icon) {
    // A sheet with a turn arrow, not a mirror glyph: Flip turns the paper over
    // to show its other side, which is not the same as mirroring the shape.
    case 'flip':
      return <RotateCcwSquare size={size} />;
    // A viewfinder, not a rewind: this recentres the eye on the model rather
    // than undoing anything the user did to the paper.
    case 'reset-view':
      return <Focus size={size} />;
    // A three-axis gizmo: this declares which way is up, so the glyph is about
    // the frame rather than about rotating — nothing here turns the model, it
    // renames the pole the turntable spins on. An arrow-to-a-line said that too,
    // but it is also the universal glyph for "upload", which is what it read as.
    case 'set-upright':
      return <Axis3d size={size} />;
    // The figure's appearance, all of it: render style, side, colours, shadow.
    case 'style':
      return <Paintbrush size={size} />;
    case 'display-style':
      return <Layers size={size} />;
    // The same sheet-with-a-turn-arrow as Flip: Side is the state that verb
    // toggles, and sharing the glyph says so. Not a mirror glyph, for the
    // reason Flip's comment gives.
    case 'side':
      return <RotateCcwSquare size={size} />;
    case 'another':
      return <ChevronRight size={size} />;
    case 'previous':
      return <ChevronLeft size={size} />;
    // Rewind-to-start, so the wrap at the end of a lap reads as what it is.
    case 'first-solution':
      return <ChevronFirst size={size} />;
    case 'refold':
      return <RefreshCw size={size} />;
    // No glyph: none says "layer order" (Layers is already Render as, and the
    // Diagram's Precreases and Spread), and one concept keeps one icon. The
    // toolbar draws its word instead, and the menu leaves its icon column empty.
    case 'layer-order':
      return null;
    // The pin that holds something still: the Layer order dialog's Hold still,
    // the simulator's pin and Pin vertex draw it too. One concept, one icon.
    case 'hold-still':
      return <Pin size={size} />;
    case 'export':
      return <FileDown size={size} />;
    case 'duplicate':
      return <Copy size={size} />;
    case 'delete':
      return <Trash2 size={size} />;
    // A 3D verdict. Two glyphs rather than one tinted glyph, so the difference
    // between "it draws but passes through itself" and "its layers could not be
    // ordered" survives a colourblind reader and a monochrome screenshot.
    case 'notice-warn':
      return <TriangleAlert size={size} />;
    case 'notice-error':
      return <OctagonAlert size={size} />;
  }
}
