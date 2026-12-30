/**
 * A diagram's steps as files of their own (D11): one SVG for each step with a
 * picture, with its number and instruction when asked, for a ZIP of SVGs or
 * of PNGs rasterised from them.
 *
 * - **Same canvas for every step:** every file is the canvas, W × H mm. The
 *   picture's box is the square left between the number and a five-line slot
 *   for the instruction. An instruction longer than its slot is cut with "…".
 * - **Cropped:** the same scales, but each file is cut to its own drawing,
 *   with the whole instruction under it.
 *
 * How large a picture that knows its paper is drawn is the export's choice
 * (`StepFileModelSize`): filling its box, at one scale for every step, or as
 * the pages size it. One that does not (an upload with no scale) fills its box
 * in all three; a 3D fold, which a page fits to its cell, fills it in all but
 * one scale, where its camera says how large it is (`cameraPaperScale.ts`).
 *
 * A step with no picture has no file. Each file embeds the faces it sets, cut
 * to what it sets, so it opens anywhere as it looks here.
 *
 * How a file prints its number is one of the pages' choices, theirs until the
 * export says otherwise (`stepFileNumber.ts`): at the canvas's corner, or a
 * cropped file's drawing's; by the drawing, as a flow page sets it
 * (`stepNumberPlace.ts`); in bold before the instruction, the canvas keeping no
 * room over the picture for it; or not at all.
 *
 * An enlarged step (Revision 2) is its window, framed alone, at the size the
 * pages print it — the page's enlargement of the area it enlarges, as the
 * page prints that (Zach, 2026-10-07) — no larger than its file's box holds.
 * Its area's own file is drawn at its files' scale, which can be far
 * smaller than its page's: measured against that, the crane's step 22 printed
 * half its page size. Where each step fills its file, so does it. No enlarge
 * arrow: files are steps, not the gutters between them.
 *
 * Pure: no DOM, no store.
 */
import { PT_PER_MM, type PaperSvgResult } from '../../lib/paper/paperSvg';
import type { DiagramDocument } from '../document/diagramDocument';
import { unplacedDiagram } from '../document/stepPlace';
import type { DiagramFonts } from '../fonts/diagramFonts';
import { embeddedFontFaces } from '../fonts/fontEmbedding';
import type { FontSubsetter } from '../fonts/fontSubset';
import { stepPictureSource } from '../pictures/paintDiagramStep';
import { stepNumberElement, stepTextElement, svgDocument } from '../pages/composeDiagramPage';
import {
  STEP_NUMBER_SIZE_MM,
  STEP_TEXT_LEADING_MM,
  STEP_TEXT_SIZE_MM,
  pictureFit,
  scaleRuns,
  type LayoutStep,
  type SetLine,
} from '../pages/diagramPageLayout';
import {
  diagramLabelTexts,
  diagramLayoutSteps,
  diagramUploadTexts,
  largestHeld,
  layoutDiagram,
  MEASURE_SETTLED,
} from '../pages/diagramPages';
import { fontTextSetter } from '../pages/fontTextSetter';
import { cellPicture, layoutPicture } from '../pages/pagePictures';
import { pictureInk } from '../pages/pictureInk';
import { captionRunIn, numbersStandApart, stepNumberChoicePatch } from '../pages/stepNumberDisplay';
import { numberByInk, type NumberPlace, type SetNumber } from '../pages/stepNumberPlace';
import { linesAcrossMm } from '../pages/textDirection';
import { withCameraPaperScales } from './cameraPaperScale';
import { stepFileNumber } from './stepFileNumber';
import {
  ASCENT_EM,
  CROPPED_TEXT_MIN_WIDTH_MM,
  DESCENT_EM,
  NUMBER_BASELINE_MM,
  PAD_MM,
  PICTURE_TOP_MM,
  pictureBoxOf,
  STEP_FILE_TEXT_LINES,
  TEXT_GAP_MM,
  textSlotMm,
  type StepFileModelSize,
  type StepFileOptions,
} from './stepFileGeometry';
import { stepsOf, type DiagramStep } from '../document/diagramDocument';

export {
  STEP_FILE_MM_RANGE,
  STEP_FILE_TEXT_LINES,
  stepFileMinHeightMm,
  type StepFileOptions,
} from './stepFileGeometry';

/** A file's ground when it is not transparent: the page's white. */
const BACKGROUND = '#ffffff';

export interface StepFile {
  stepId: string;
  /** The step's number in the diagram, 1-based: a skipped step keeps its own. */
  number: number;
  /** The file's name in the archive, before its extension: `<title>-step-07`. */
  fileStem: string;
  /** The mm per pattern unit its picture is drawn at; null for one that is not whole paper (an upload, an enlarged step). */
  mmPerUnit: number | null;
}

export interface PreparedStepFiles {
  /** A file for each step with a picture, in order. */
  files: StepFile[];
  /** The numbers of the steps with no picture: they have no file. */
  skipped: number[];
  /** The numbers of the steps whose instruction was cut to its slot. */
  cut: number[];
  /** Characters no font has: drawn as a missing-glyph box. */
  missing: string[];
  /** File `index` (of `files`) as an SVG document. */
  compose: (index: number) => PaperSvgResult;
}

/** The least of its box's fit a picture is drawn at to keep its whole reach on a canvas of one size. */
const CANVAS_KEEP = 0.5;

/** How many times the scales may be found again for a picture that does not hold at its own. */
const HOLD_PASSES = 8;

/**
 * Each picture's scale, from the largest each holds its box at: its own, the
 * smallest of them all, or the pages' runs of them ({@link scaleRuns}).
 */
const MODEL_SCALES: Record<StepFileModelSize, (held: readonly number[]) => number[]> = {
  diagram: (held) =>
    scaleRuns(held.map((fit) => ({ own: fit, shared: fit }))).map(({ scale }) => scale),
  fill: (held) => [...held],
  one: (held) => held.map(() => Math.min(...held)),
};

/**
 * The mm per unit each step's paper picture is drawn at in a box, by step id:
 * {@link MODEL_SCALES} over the largest scale at which each holds the box, its
 * marks as the pages count them, measured at that scale (`largestHeld`) — a
 * grid's rule, the box being all the room a file has. On a canvas of one size
 * (`canvas`, the room round the box's centre), where marks the floor lets
 * reach out of the box would be cut at its edge, no larger than keeps a
 * picture's whole reach on the canvas, placed in the box as a file places it —
 * or off it the least it can, never drawn under {@link CANVAS_KEEP} of its
 * box's fit for it. A picture drawn smaller than its own, whose marks reach
 * out unevenly, may not hold there: the scales are found again with it held to
 * the largest at which it does.
 */
function stepScales(
  document: DiagramDocument,
  boxMm: number,
  canvas: { across: number; down: number } | null,
  modelSize: StepFileModelSize
): Map<string, number> {
  const lip = canvas
    ? { across: (canvas.across - boxMm) / 2, down: (canvas.down - boxMm) / 2 }
    : null;
  const pictures = stepsOf(document).flatMap((step) => {
    const measured = (scale: number | null) =>
      layoutPicture(
        step,
        document.assets,
        document.style,
        scale === null ? null : { mmPerUnit: scale }
      );
    if (measured(null)?.kind !== 'paper') return [];
    const boxFit = largestHeld((scale) => pictureFit(measured(scale), boxMm, boxMm));
    if (boxFit === null || !(boxFit > 0)) return [];
    /** Its fit measured at `scale`: in the box, and on the canvas. */
    const fit = (scale: number | null) => {
      const picture = measured(scale);
      const inBox = pictureFit(picture, boxMm, boxMm);
      if (!lip || inBox === null) return inBox;
      const onCanvas = pictureFit(picture, boxMm, boxMm, { lip, from: CANVAS_KEEP * boxFit });
      return onCanvas === null ? inBox : Math.min(inBox, onCanvas);
    };
    const held = lip ? largestHeld(fit) : boxFit;
    return held !== null && held > 0 ? [{ id: step.id, fit, held }] : [];
  });
  const chosen = () => MODEL_SCALES[modelSize](pictures.map(({ held }) => held));
  let scales = chosen();
  for (let pass = 0; pass < HOLD_PASSES; pass += 1) {
    let lowered = false;
    pictures.forEach((picture, index) => {
      const scale = scales[index]!;
      const there = picture.fit(scale);
      if (there !== null && there >= scale * (1 - MEASURE_SETTLED)) return;
      const holds = largestHeld(picture.fit, scale) ?? 0;
      if (!(holds > 0 && holds < picture.held)) return;
      picture.held = holds;
      lowered = true;
    });
    if (!lowered) break;
    scales = chosen();
  }
  return new Map(pictures.map(({ id }, index) => [id, scales[index]!]));
}

/**
 * The longer side, mm, an enlarged step's window is drawn at in its file: as
 * the pages print it (`pageFrameMm`, its cell's window), so the file shows
 * the step enlarged as the page does, no larger than the box holds its
 * content and marks at; the largest the box holds where the pages give no
 * size. Null for a step that is not enlarged.
 */
export function zoomFileFrameMm(
  document: DiagramDocument,
  laidOut: LayoutStep,
  step: DiagramStep,
  box: { x: number; y: number; size: number },
  pageFrameMm: number | null
): number | null {
  if (!laidOut.zoom || laidOut.picture?.kind !== 'zoom') return null;
  const measured = (scale: number | null) =>
    layoutPicture(
      step,
      document.assets,
      document.style,
      scale === null ? null : { frameMm: scale }
    );
  const fit = largestHeld((scale) => pictureFit(measured(scale), box.size, box.size));
  if (fit === null || !(fit > 0)) return null;
  return pageFrameMm !== null && pageFrameMm > 0 && Number.isFinite(pageFrameMm)
    ? Math.min(pageFrameMm, fit)
    : fit;
}

/**
 * A number placed by its drawing on a canvas of one size, kept inside the clear
 * space round the canvas's edges: a drawing that reaches the top of its box
 * leaves a little less than the gap over it.
 */
function heldOnCanvas(
  place: NumberPlace,
  figures: SetNumber,
  widthMm: number
): { x: number; y: number } {
  return {
    x: Math.max(PAD_MM, Math.min(place.x, widthMm - PAD_MM - figures.width)),
    y: Math.max(PAD_MM + figures.above, place.baseline),
  };
}

export function prepareStepFiles(
  placed: DiagramDocument,
  fonts: DiagramFonts,
  subsetter: FontSubsetter,
  options: StepFileOptions
): PreparedStepFiles {
  // Hand placement is the pages' alone: a file, and the page an enlarged
  // step's window is read from, put every step where its cell does.
  const paged = unplacedDiagram(placed);
  // One scale takes in the 3D steps, which a page fits to their cells.
  const document = options.modelSize === 'one' ? withCameraPaperScales(paged) : paged;
  const setter = fontTextSetter(
    (key, weight) => fonts.font(key, weight)?.metrics ?? null,
    document.hanStyle
  );
  const numbered = stepFileNumber(options, document.page);
  // The choice as a page's setup says it, for what reads one.
  const numbers = stepNumberChoicePatch(numbered, 'flow');
  const apart = numbersStandApart(numbers);
  const box = pictureBoxOf({ ...options, number: numbered });
  // A file per step: a turn between two (D22) has no picture of its own.
  const steps = stepsOf(document);
  // A canvas of one size: the room round the box's centre, the pad included.
  const middle = box.y + box.size / 2;
  const canvas = options.sameSize
    ? { across: options.widthMm, down: 2 * Math.min(middle, options.heightMm - middle) }
    : null;
  // Its letters and marks keep their pt size, so how far they reach past a
  // picture is known only at its scale: each found where it holds, measured
  // there, as the pages find theirs (`layoutDiagram`).
  const layoutSteps = diagramLayoutSteps(document);
  const scales = stepScales(document, box.size, canvas, options.modelSize);
  /**
   * The window each enlarged step's page cell prints, mm: what its file is
   * drawn at unless each step fills its file. The pages laid out once, on the
   * first enlarged step's file, by a setter of their own, so what their title
   * sets is not counted here.
   */
  let pageFrames: Map<string, number> | null = null;
  const pageFrameOf = (stepId: string): number | null => {
    if (!pageFrames) {
      const pageSetter = fontTextSetter(
        (key, weight) => fonts.font(key, weight)?.metrics ?? null,
        document.hanStyle
      );
      const enlarged = new Set(
        layoutSteps.filter((each) => each.picture?.kind === 'zoom').map((each) => each.id)
      );
      pageFrames = new Map();
      for (const cell of layoutDiagram(paged, pageSetter).pages.flatMap((page) => page.cells)) {
        if (enlarged.has(cell.stepId) && cell.frameMm !== null)
          pageFrames.set(cell.stepId, cell.frameMm);
      }
    }
    return pageFrames.get(stepId) ?? null;
  };

  const digits = String(steps.length).length;
  const title = document.title.trim() || 'Diagram';
  const files: (StepFile & { index: number; lines: SetLine[]; runIn?: string })[] = [];
  const skipped: number[] = [];
  const cut: number[] = [];
  const textWidthMm = options.widthMm - 2 * PAD_MM;
  steps.forEach((step, index) => {
    const number = index + 1;
    if (!stepPictureSource(step, document.assets)) {
      skipped.push(number);
      return;
    }
    let lines: SetLine[] = [];
    const runIn = captionRunIn(numbers, number, step.text);
    if (options.text && (step.text.trim() !== '' || runIn)) {
      const set = (maxLines: number) =>
        setter.paragraph(
          step.text,
          textWidthMm,
          STEP_TEXT_SIZE_MM,
          maxLines,
          400,
          'collapse',
          runIn
        );
      const all = set(Number.MAX_SAFE_INTEGER);
      lines = all.lines;
      if (options.sameSize && all.linesNeeded > STEP_FILE_TEXT_LINES) {
        lines = set(STEP_FILE_TEXT_LINES).lines;
        cut.push(number);
      }
    }
    files.push({
      stepId: step.id,
      number,
      fileStem: `${title}-step-${String(number).padStart(digits, '0')}`,
      mmPerUnit: scales.get(step.id) ?? null,
      index,
      lines,
      ...(runIn ? { runIn } : {}),
    });
  });
  // An upload's text is set as its file is composed; what no font has is known now.
  for (const { face, text } of [...diagramUploadTexts(document), ...diagramLabelTexts(document)]) {
    setter.runs(text, face);
  }
  if (apart) for (const { number } of files) setter.line(String(number), STEP_NUMBER_SIZE_MM, 700);

  return {
    files: files.map(({ stepId, number, fileStem, mmPerUnit }) => ({
      stepId,
      number,
      fileStem,
      mmPerUnit,
    })),
    skipped,
    cut,
    missing: [...setter.missing],
    compose(fileIndex) {
      const file = files[fileIndex];
      if (!file) throw new RangeError(`No step file ${fileIndex}`);
      const step = steps[file.index]!;
      const usage = new Map<string, Set<string>>();
      const count = (face: string, text: string) => {
        const characters = usage.get(face) ?? new Set<string>();
        for (const character of text) characters.add(character);
        usage.set(face, characters);
      };
      const laidOut = layoutSteps[file.index];
      const zoomFrame =
        laidOut?.picture?.kind === 'zoom'
          ? zoomFileFrameMm(
              document,
              laidOut,
              step,
              box,
              options.modelSize === 'fill' ? null : pageFrameOf(step.id)
            )
          : null;
      const picture = cellPicture(
        step,
        document.assets,
        document.style,
        { pictureMm: box, mmPerUnit: file.mmPerUnit, frameMm: zoomFrame },
        's-',
        { hanStyle: document.hanStyle, runs: setter.runs }
      );
      const body: string[] = [];
      if (picture) {
        body.push(picture.markup);
        for (const { face, characters } of picture.text) count(face, characters);
      }
      const drawn = picture
        ? {
            x: picture.boundsPt.x / PT_PER_MM,
            y: picture.boundsPt.y / PT_PER_MM,
            w: picture.boundsPt.width / PT_PER_MM,
            h: picture.boundsPt.height / PT_PER_MM,
          }
        : { x: box.x, y: box.y, w: box.size, h: box.size };

      // Where the number and the instruction go: the canvas's places, or the
      // drawing's — the number by its ink where it goes so, else over the
      // drawing's corner.
      const numberLine = setter.line(String(file.number), STEP_NUMBER_SIZE_MM, 700);
      const figures = {
        width: numberLine.widthMm,
        ...setter.ink(numberLine, STEP_NUMBER_SIZE_MM),
      };
      const byInk =
        numbered === 'ink' && picture ? numberByInk(pictureInk(picture.markup), figures) : null;
      const numberAt = byInk
        ? options.sameSize
          ? heldOnCanvas(byInk, figures, options.widthMm)
          : { x: byInk.x, y: byInk.baseline }
        : options.sameSize
          ? { x: PAD_MM, y: PAD_MM + NUMBER_BASELINE_MM }
          : { x: drawn.x, y: drawn.y - (PICTURE_TOP_MM - NUMBER_BASELINE_MM) };
      let lines = file.lines;
      let textAt = { x: PAD_MM, y: options.heightMm - PAD_MM - textSlotMm() + TEXT_GAP_MM };
      let textRoomMm = textWidthMm;
      if (!options.sameSize) {
        textAt = { x: drawn.x, y: drawn.y + drawn.h + TEXT_GAP_MM };
        textRoomMm = Math.min(textWidthMm, Math.max(drawn.w, CROPPED_TEXT_MIN_WIDTH_MM));
        if (lines.length > 0 && textRoomMm < textWidthMm) {
          lines = setter.paragraph(
            step.text,
            textRoomMm,
            STEP_TEXT_SIZE_MM,
            Number.MAX_SAFE_INTEGER,
            400,
            'collapse',
            file.runIn
          ).lines;
        }
        // One that reads from right to left starts under the drawing's right edge.
        if (lines[0]?.rtl) textAt.x = drawn.x + drawn.w - textRoomMm;
      }

      // What the file draws, for a cropped file's edges.
      const extent = {
        left: drawn.x,
        top: drawn.y,
        right: drawn.x + drawn.w,
        bottom: drawn.y + drawn.h,
      };
      const include = (left: number, top: number, right: number, bottom: number) => {
        extent.left = Math.min(extent.left, left);
        extent.top = Math.min(extent.top, top);
        extent.right = Math.max(extent.right, right);
        extent.bottom = Math.max(extent.bottom, bottom);
      };
      if (apart) {
        body.push(stepNumberElement(numberLine, numberAt.x, numberAt.y, count));
        include(
          numberAt.x,
          numberAt.y - ASCENT_EM * STEP_NUMBER_SIZE_MM,
          numberAt.x + numberLine.widthMm,
          numberAt.y + DESCENT_EM * STEP_NUMBER_SIZE_MM
        );
      }
      if (lines.length > 0) {
        body.push(stepTextElement(lines, textAt.x, textAt.y, textRoomMm, count));
        const across = linesAcrossMm(lines, textAt.x, textRoomMm);
        include(
          across.x,
          textAt.y - ASCENT_EM * STEP_TEXT_SIZE_MM,
          across.x + across.w,
          textAt.y + (lines.length - 1) * STEP_TEXT_LEADING_MM + DESCENT_EM * STEP_TEXT_SIZE_MM
        );
      }

      const frame = options.sameSize
        ? { x: 0, y: 0, w: options.widthMm, h: options.heightMm }
        : {
            x: extent.left - PAD_MM,
            y: extent.top - PAD_MM,
            w: extent.right - extent.left + 2 * PAD_MM,
            h: extent.bottom - extent.top + 2 * PAD_MM,
          };
      const widthPt = frame.w * PT_PER_MM;
      const heightPt = frame.h * PT_PER_MM;
      const originPt = { x: frame.x * PT_PER_MM, y: frame.y * PT_PER_MM };
      if (!options.transparent) {
        body.unshift(
          `<rect x="${num(originPt.x)}" y="${num(originPt.y)}" width="${num(widthPt)}" height="${num(heightPt)}" ` +
            `fill="${BACKGROUND}"/>`
        );
      }
      const svg = svgDocument({
        widthPt,
        heightPt,
        originPt,
        fonts: embeddedFontFaces(
          new Map([...usage].map(([face, characters]) => [face, [...characters].join('')])),
          fonts,
          subsetter
        ),
        body,
      });
      return { svg, widthPt, heightPt };
    },
  };
}

function num(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 1000) / 1000);
}
