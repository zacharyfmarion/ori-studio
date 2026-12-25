/**
 * The arrows the folded pane draws for the fold a tool is previewing: what
 * Fold says of the step, and what it is given back to draw.
 *
 * They are the arrows a diagram draws for the same step, and what places
 * those is the Diagram's, which Fold does not import
 * (`fold/foldDiagramBoundary.test.ts`). So this module asks, in Fold's own
 * terms, and whoever mounts the canvas answers through
 * {@link FoldPreviewArrowsContext} (`workspaces/FoldPanelWithArrows.tsx`).
 */
import { createContext } from 'react';
import type { Point } from '../../lib/geometry';
import type { StepDiagramPrimitive } from '../../lib/stepDiagram/stepDiagramModel';
import type { FoldOp, FoldStepNode } from '../document/foldSequenceDocument';
import type { FoldActionGeometry, FoldScene } from '../engine/foldEngineWire';

/** A step as it is previewed: what its arrows are drawn from. */
export interface FoldPreviewStep {
  /** The flat state on screen, which the step folds from. */
  parent: FoldScene;
  /** The state it lands; null when it is refused, or lands 3D. */
  child: FoldScene | null;
  op: FoldOp;
  /** The engine's picture of the step: as landed, or for one refused, as asked. */
  action: FoldActionGeometry;
  /** The step it follows, by its id; null for one made on the sheet. */
  follows: string | null;
}

/** The sizes a step's arrows are drawn at, in the units of the space they are in. */
export interface FoldArrowSizes {
  /** One ink. */
  ink: number;
  /** A ring's radius. */
  ringRadius: number;
  /** The pens the paper's edges, a step's fold lines and the arrows are drawn in. */
  pens: Record<'edge' | 'valley' | 'mountain' | 'arrow', { width: number; color: string }>;
}

/** A step's arrows, laid: drawn at any size from here on. */
export interface FoldPreviewArrows {
  /** Where the space their primitives are in lies on the state: its origin, and the length of one of its units. */
  space: { origin: Point; unit: number };
  drawnAt: (sizes: FoldArrowSizes) => FoldDrawnArrows;
}

export interface FoldDrawnArrows {
  /** The arrows, and the circles they stop at the rim of. */
  primitives: readonly StepDiagramPrimitive[];
  /** Which of the primitives are arrows: the circles are the letters' to draw. */
  arrows: readonly number[];
}

/** Lays the arrows of a step of the sequence whose steps are `steps`; null for one that has none. */
export type LayFoldPreviewArrows = (
  step: FoldPreviewStep,
  steps: readonly FoldStepNode[]
) => FoldPreviewArrows | null;

/** What lays the arrows of the canvas below it: none are drawn without it. */
export const FoldPreviewArrowsContext = createContext<LayFoldPreviewArrows | null>(null);
