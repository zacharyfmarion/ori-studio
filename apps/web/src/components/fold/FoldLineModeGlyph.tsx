import type { ReactElement, ReactNode } from 'react';
import type { FoldLineModeId } from '../../fold/tools/foldLineModes';
import { FoldKindMark } from './FoldKindMark';

/** A rail glyph's size, in px: every Fold rail icon's, and the line modes' wherever they are shown. */
export const FOLD_GLYPH_SIZE = 20;

const SIZE = FOLD_GLYPH_SIZE;

/** The dash a glyph draws a fold line in: the line the tool locates. */
const FOLD_DASH = '2.4 2.2';

/**
 * One stroke in the rail's ink, for a glyph drawn here and in `FoldToolGlyph`:
 * drawn on a {@link FOLD_GLYPH_SIZE} grid, shown at `size`.
 */
export function FoldGlyph({ children, size = SIZE }: { children: ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** A reference point: filled. */
const Dot = ({ x, y }: { x: number; y: number }) => (
  <circle cx={x} cy={y} r={1.6} fill="currentColor" stroke="none" />
);
/** A point the fold passes through but does not move: open. */
const Ring = ({ x, y }: { x: number; y: number }) => <circle cx={x} cy={y} r={1.9} />;
/** The fold line the mode locates. */
const FoldLine = ({ d }: { d: string }) => <path d={d} strokeDasharray={FOLD_DASH} />;

/**
 * Each line mode's picture: the references it takes — points filled, a pivot
 * open, edges solid — and the fold line it finds, dashed. Fold's rail wears
 * it, and so does any surface that locates a line the same way (the Diagram's
 * Line tool, implementation-plans/annotate-axiom-line-mode.md): one concept,
 * one icon.
 */
export function FoldLineModeGlyph({
  mode,
  size = SIZE,
}: {
  mode: FoldLineModeId;
  /** Its size on screen, in px: the rail's {@link FOLD_GLYPH_SIZE}, or smaller beside a label. */
  size?: number;
}): ReactElement {
  switch (mode) {
    case 'axiom-1':
      return (
        <FoldGlyph size={size}>
          <FoldLine d="M3 17 17 3" />
          <Dot x={6.5} y={13.5} />
          <Dot x={13.5} y={6.5} />
        </FoldGlyph>
      );
    case 'axiom-2':
      return (
        <FoldGlyph size={size}>
          <FoldLine d="M10 2v16" />
          <Dot x={4} y={14} />
          <Dot x={16} y={14} />
          <path d="M5 10Q10 4 15 10M12.9 9.6 15 10l.3-2.2" />
        </FoldGlyph>
      );
    case 'axiom-3':
      return (
        <FoldGlyph size={size}>
          <path d="M2 17h16M2 17 14 5" />
          <FoldLine d="M2 17 18 10.4" />
        </FoldGlyph>
      );
    case 'axiom-4':
      return (
        <FoldGlyph size={size}>
          <path d="M2 14h16" />
          <FoldLine d="M10 2v16" />
          <Dot x={10} y={7} />
        </FoldGlyph>
      );
    case 'axiom-5':
      return (
        <FoldGlyph size={size}>
          <path d="M2 17h16" />
          <Dot x={5} y={6} />
          <Ring x={14} y={5} />
          <FoldLine d="M13.2 6.8 8 18" />
        </FoldGlyph>
      );
    case 'axiom-6':
      return (
        <FoldGlyph size={size}>
          <path d="M2 17h16M3 2v15" />
          <Dot x={8} y={7} />
          <Dot x={14} y={11} />
          <FoldLine d="M6 18 18 4" />
        </FoldGlyph>
      );
    case 'axiom-7':
      return (
        <FoldGlyph size={size}>
          <path d="M2 17h12M17 2v16" />
          <Dot x={7} y={7} />
          <FoldLine d="M2 12h13" />
        </FoldGlyph>
      );
    case 'free':
      return (
        <FoldGlyph size={size}>
          <FoldLine d="M5.4 13.6 14.6 6.4" />
          <Ring x={4} y={15} />
          <Ring x={16} y={5} />
        </FoldGlyph>
      );
    case 'crease':
      // A crease already there: the solid line, where a precrease is dashed.
      return <FoldKindMark kind="crease" size={size} />;
  }
}
