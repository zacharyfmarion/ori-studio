/**
 * What the diagram's export remembers (D11): the file it last wrote — one PDF
 * of the pages, the pages as one SVG, the steps as files, a video or a web page — and how. The
 * dialog opens on it, and a save remembers what the dialog wrote. How a video is made is kept
 * apart (`foldVideoSettings.ts`), with Fold's.
 *
 * Pure data and its normaliser; the settings store reads and writes this
 * shape and nothing else reads the stored JSON.
 */
import type { DiagramPageSetup } from '../document/diagramDocument';
import { STEP_NUMBER_CHOICES, type DiagramStepNumberChoice } from '../pages/stepNumberDisplay';
import type { DiagramPdfMode } from './diagramPdf';
import {
  STEP_FILE_MM_RANGE,
  STEP_FILE_MODEL_SIZES,
  stepFileMinHeightMm,
  type StepFileOptions,
} from './stepFileGeometry';
import { stepFileNumber } from './stepFileNumber';

/** One PDF of the pages, one SVG of them laid out in spreads (`diagramSheet.ts`), or a ZIP with a file for each step. */
export type DiagramExportKind = 'pdf' | 'svg' | 'steps';

/** The export window's tabs: those files, and the steps as a video or as a page to fold from. */
export type DiagramExportTab = DiagramExportKind | 'video' | 'web-page';

export type StepFileFormat = 'svg' | 'png';

/** The densities a step's PNG is offered at: a print's, and a fine print's. */
export const STEP_FILE_DPIS = [300, 600] as const;
export type StepFileDpi = (typeof STEP_FILE_DPIS)[number];

export interface DiagramExportSettings extends StepFileOptions {
  kind: DiagramExportTab;
  /** The PDF's: to print at home, or to send to a print shop. */
  pdf: DiagramPdfMode;
  /** The step files'. */
  format: StepFileFormat;
  dpi: StepFileDpi;
  /** The web page's: whether its readers can have the crease patterns. */
  creasePatterns: boolean;
}

export const DEFAULT_DIAGRAM_EXPORT_SETTINGS: DiagramExportSettings = {
  kind: 'pdf',
  pdf: 'home',
  format: 'svg',
  dpi: 300,
  creasePatterns: true,
  number: null,
  text: true,
  sameSize: true,
  modelSize: 'diagram',
  widthMm: 80,
  heightMm: 100,
  transparent: true,
};

/**
 * Read untrusted settings field by field: what is missing or wrong is the
 * default, and the canvas is held to its range, tall enough for the number and
 * the text it carries — as they print for the diagram whose pages are `page`,
 * or, for the settings kept between diagrams, for the one that needs least.
 */
export function normalizeDiagramExportSettings(
  source: unknown,
  page?: DiagramPageSetup
): DiagramExportSettings {
  const raw = source && typeof source === 'object' ? (source as Record<string, unknown>) : {};
  const fallback = DEFAULT_DIAGRAM_EXPORT_SETTINGS;
  const oneOf = <T extends string | number>(
    value: unknown,
    options: readonly T[],
    otherwise: T
  ): T => (options.includes(value as T) ? (value as T) : otherwise);
  const flag = (value: unknown, otherwise: boolean) =>
    typeof value === 'boolean' ? value : otherwise;
  const number = numberChoice(raw.number);
  const text = flag(raw.text, fallback.text);
  const printed = page ? stepFileNumber({ number, text }, page) : (number ?? 'hidden');
  return {
    kind: oneOf(raw.kind, ['pdf', 'svg', 'steps', 'video', 'web-page'] as const, fallback.kind),
    pdf: oneOf(raw.pdf, ['home', 'print-shop'] as const, fallback.pdf),
    format: oneOf(raw.format, ['svg', 'png'] as const, fallback.format),
    dpi: oneOf(raw.dpi, STEP_FILE_DPIS, fallback.dpi),
    creasePatterns: flag(raw.creasePatterns, fallback.creasePatterns),
    number,
    text,
    sameSize: flag(raw.sameSize, fallback.sameSize),
    modelSize: oneOf(raw.modelSize, STEP_FILE_MODEL_SIZES, fallback.modelSize),
    widthMm: clampMm(raw.widthMm, fallback.widthMm, STEP_FILE_MM_RANGE.min),
    heightMm: clampMm(
      raw.heightMm,
      fallback.heightMm,
      stepFileMinHeightMm({ number: printed, text })
    ),
    transparent: flag(raw.transparent, fallback.transparent),
  };
}

/** How the files print their numbers. It was on or off until 2026-12-24: on read the pages' way, which null still does. */
function numberChoice(value: unknown): DiagramStepNumberChoice | null {
  if (value === false) return 'hidden';
  return STEP_NUMBER_CHOICES.includes(value as DiagramStepNumberChoice)
    ? (value as DiagramStepNumberChoice)
    : null;
}

function clampMm(value: unknown, otherwise: number, min: number): number {
  const mm = typeof value === 'number' && Number.isFinite(value) ? value : otherwise;
  return Math.min(STEP_FILE_MM_RANGE.max, Math.max(Math.ceil(min), mm));
}
