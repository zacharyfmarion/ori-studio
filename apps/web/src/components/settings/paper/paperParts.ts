/**
 * The parts of a paper style a person changes one at a time in Settings ▸ Paper: a side of
 * the paper, a kind of line, or the light. Every row of its inspector is one, every part of
 * its pictures shows one, and at most one is open.
 *
 * Pure.
 */
import {
  getPaperStyleField,
  setPaperStyleField,
  type Hex,
  type PaperStyle,
  type PaperStyleField,
  type Pen,
} from '../../../lib/paper/paperStyle';

export const PAPER_SIDE_PARTS = ['front', 'back'] as const;
export type PaperSidePart = (typeof PAPER_SIDE_PARTS)[number];

/** The lines the paper itself has. */
export const SHEET_LINE_PARTS = ['edges', 'mountainFolds', 'valleyFolds', 'auxCreases'] as const;
/** The ones only a diagram's step draws, on the back of the paper. */
export const STEP_LINE_PARTS = [
  'mountainDiagramCreases',
  'valleyDiagramCreases',
  'arrows',
] as const;
export type PaperStepPart = (typeof STEP_LINE_PARTS)[number];
export type PaperLinePart = (typeof SHEET_LINE_PARTS)[number] | PaperStepPart;

export type PaperPart = PaperSidePart | PaperLinePart | 'light';

export function isPaperSidePart(part: PaperPart): part is PaperSidePart {
  return part === 'front' || part === 'back';
}

export function isPaperLinePart(part: PaperPart): part is PaperLinePart {
  return !isPaperSidePart(part) && part !== 'light';
}

export function isPaperStepPart(part: PaperPart): part is PaperStepPart {
  return (STEP_LINE_PARTS as readonly PaperPart[]).includes(part);
}

/** The field of the style that holds a line's pen. */
export type PaperPenField = Exclude<PaperLinePart, 'auxCreases'> | 'auxCreases.pen';

export function penField(part: PaperLinePart): PaperPenField {
  return part === 'auxCreases' ? 'auxCreases.pen' : part;
}

export function penOf(style: PaperStyle, part: PaperLinePart): Pen {
  return getPaperStyleField(style, penField(part));
}

export function withPen(style: PaperStyle, part: PaperLinePart, pen: Pen): PaperStyle {
  return setPaperStyleField(style, penField(part), pen);
}

/** The field a side's or a line's colour is in. */
export function colorField(part: PaperSidePart | PaperLinePart): PaperStyleField {
  return isPaperSidePart(part) ? `paper.${part}` : penField(part);
}

export function colorOf(style: PaperStyle, part: PaperSidePart | PaperLinePart): Hex {
  return isPaperSidePart(part) ? style.paper[part] : penOf(style, part).color;
}
