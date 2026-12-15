import type { ReactElement } from 'react';
import {
  ArrowDownToDot,
  ArrowDownToLine,
  ArrowUpFromLine,
  BetweenHorizontalStart,
  Divide,
  Flower2,
  Rabbit,
  RotateCcwSquare,
  RotateCw,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { CpToolGlyph } from '../../cp-workspace/toolCatalog/cpToolGlyph';
import { LayerOrderIcon } from '../ui/LayerOrderIcon';
import { cpActionByOperation } from '../../lib/oristudioCpActions';
import type { FoldRailItemId, FoldSinkToolId } from '../../fold/tools/foldToolCatalog';
import { FoldRepeatGlyph } from './FoldActionIcon';
import { FOLD_GLYPH_SIZE, FoldGlyph, FoldLineModeGlyph } from './FoldLineModeGlyph';
import { FoldKindMark } from './FoldKindMark';

const SIZE = FOLD_GLYPH_SIZE;

/**
 * Edit's Rabbit Ear tool (Oriedita's `Inward`): the rabbit ear is drawn as
 * Edit's rail draws it, so the one fold looks the same in both workspaces
 * (owner feedback, 2026-10-12).
 */
const EDIT_RABBIT_EAR = cpActionByOperation('Inward');

/** The sinks: the point pushed down to the line, into a pocket, or pulled back up. */
const SINK_ICONS: Readonly<Record<FoldSinkToolId, LucideIcon>> = {
  'open-sink': ArrowDownToLine,
  'closed-sink': ArrowDownToDot,
  unsink: ArrowUpFromLine,
};

/**
 * Every Fold rail item's icon: a fold's symbol in the control's ink; a line
 * mode's picture of what it locates; Edit's own glyph for the rabbit ear; the
 * diagram's repeat symbol for Repeat; the app's own icons for the tuck, the Divide line, Unfold to step, the model
 * verbs (Turn over is the turn-over icon of Edit's Flip and the Diagram's
 * turns), the other vertex folds and the sinks.
 * `compact`: beside text in a toolbar button, at the text's scale, as Edit's
 * "Tools" trigger draws its glyph.
 */
export function FoldToolGlyph({
  id,
  compact = false,
}: {
  id: FoldRailItemId;
  compact?: boolean;
}): ReactElement {
  switch (id) {
    case 'valley':
    case 'mountain':
    case 'precrease':
    case 'inside-reverse':
    case 'crimp':
      return <FoldKindMark kind={id} size={compact ? 16 : SIZE} />;
    case 'pleat':
      return (
        <FoldGlyph>
          <path d="M19 7.5H5L15 12.5H1" />
        </FoldGlyph>
      );
    case 'squash':
    case 'swivel': {
      // Enlarge the paper while matching Petal's visible stroke weight.
      // Both SVGs use a 24-unit viewBox; Petal is SIZE pixels at stroke 1.5.
      const size = compact ? 20 : 24;
      return <FoldKindMark kind={id} size={size} strokeWidth={(1.5 * SIZE) / size} />;
    }
    case 'tuck':
      return <BetweenHorizontalStart size={SIZE} strokeWidth={1.5} aria-hidden="true" />;
    case 'divide-line':
      return <Divide size={SIZE} strokeWidth={1.5} aria-hidden="true" />;
    case 'turn-over':
      // Edit's Flip and the Diagram's Turn over: a sheet with a turn arrow, never a mirror.
      return <RotateCcwSquare size={SIZE} strokeWidth={1.5} aria-hidden="true" />;
    case 'rotate':
      return <RotateCw size={SIZE} strokeWidth={1.5} aria-hidden="true" />;
    // The layer order's own mark, the sheets Fold with layer order… wears in Edit.
    case 'adjust-order':
      return <LayerOrderIcon size={SIZE} strokeWidth={1.5} />;
    // Collapse: a sheet and the creases it already has, solid as an existing
    // crease is drawn (`FoldKindMark`'s `crease`), that it folds along at once.
    // No other icon in the app means collapse.
    case 'collapse':
      return (
        <FoldGlyph>
          <path d="M3.5 3.5h13v13h-13z" />
          <path d="M3.5 3.5 16.5 16.5M16.5 3.5 3.5 16.5M10 3.5v13" />
        </FoldGlyph>
      );
    // The sequence tools, by the icons their header buttons and menu rows wear.
    case 'unfold-to':
      return <Undo2 size={SIZE} strokeWidth={1.5} aria-hidden="true" />;
    case 'repeat':
      return <FoldRepeatGlyph size={compact ? 16 : SIZE} />;
    case 'axiom-1':
    case 'axiom-2':
    case 'axiom-3':
    case 'axiom-4':
    case 'axiom-5':
    case 'axiom-6':
    case 'axiom-7':
    case 'free':
    case 'crease':
      return <FoldLineModeGlyph mode={id} />;
    case 'rabbit-ear':
      if (EDIT_RABBIT_EAR) return <CpToolGlyph action={EDIT_RABBIT_EAR} compact={compact} />;
      return <Rabbit size={SIZE} strokeWidth={1.5} aria-hidden="true" />;
    case 'petal':
      return <Flower2 size={SIZE} strokeWidth={1.5} aria-hidden="true" />;
    case 'open-sink':
    case 'closed-sink':
    case 'unsink': {
      const Icon = SINK_ICONS[id];
      return <Icon size={SIZE} strokeWidth={1.5} aria-hidden="true" />;
    }
  }
}
