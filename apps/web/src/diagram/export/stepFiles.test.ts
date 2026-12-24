// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import { PT_PER_MM } from '../../lib/paper/paperSvg';
import { DEFAULT_PAPER_STYLE, PEN_WIDTH_RANGE } from '../../lib/paper/paperStyle';
import {
  createDiagram,
  createStep,
  createTurn,
  DEFAULT_DIAGRAM_STYLE,
  insertSteps,
  setPageSetup,
  stepsOf,
  type DiagramDocument,
  type DiagramStep,
  type DiagramStepNumberPlace,
  type DiagramStepPlace,
} from '../document/diagramDocument';
import { cpStep, referencesStep, scenePicture } from '../document/diagramSteps.fixtures';
import { FIXTURE_FONTS, fixtureSubsetter } from '../fonts/diagramFonts.fixtures';
import type { FontSubsetter } from '../fonts/fontSubset';
import { pictureExtent } from '../pages/diagramPageLayout';
import { cellPicture, layoutPicture, printedFrameMm } from '../pages/pagePictures';
import { NUMBER_INK_GAP_MM } from '../pages/stepNumberPlace';
import { diagramLayoutSteps, preparedPages } from '../pages/diagramPages';
import { paintEnlargeArrow } from '../zoom/enlargeArrow';
import { estimateTextSetter } from '../pages/estimateTextSetter';
import { PAD_MM, pictureBoxOf } from './stepFileGeometry';
import { craneStep } from '../zoom/zoom.fixtures';
import {
  prepareStepFiles,
  stepFileMinHeightMm,
  STEP_FILE_TEXT_LINES,
  zoomFileFrameMm,
  type StepFileOptions,
} from './stepFiles';

let subsetter: FontSubsetter;
beforeAll(async () => {
  subsetter = await fixtureSubsetter();
});

const SAME: StepFileOptions = {
  number: true,
  text: true,
  sameSize: true,
  modelSize: 'diagram',
  widthMm: 80,
  heightMm: 100,
  transparent: true,
};
const LONG = 'Fold the corner up to the top edge and crease it firmly. '.repeat(8);

/**
 * Twelve steps: a one-unit sheet, an empty step, the same sheet measured as
 * two units, a References card, and more empties.
 */
function diagram(): DiagramDocument {
  const empty = (index: number) => ({
    ...createStep(() => `step-empty-${index}`),
    text: 'Nothing yet.',
  });
  const steps = [
    { ...cpStep('step-one'), text: 'Fold in half, then unfold.' },
    empty(0),
    {
      ...cpStep('step-two', undefined, { ...scenePicture('scene-2'), paperScale: 50 }),
      text: LONG,
    },
    referencesStep('step-sent'),
    ...Array.from({ length: 8 }, (_, index) => empty(index + 1)),
  ];
  return insertSteps(createDiagram({ title: 'Crane', hanStyle: 'sc' }), steps, 0);
}

const parse = (svg: string) => new DOMParser().parseFromString(svg, 'image/svg+xml');

/** The drawn sheet's width in a file, pt: its first polygon's x extent. */
function sheetWidth(svg: string): number {
  const xs = parse(svg)
    .querySelector('polygon, path')!
    .getAttribute(parse(svg).querySelector('polygon') ? 'points' : 'd')!
    .match(/-?[\d.]+/g)!
    .map(Number)
    .filter((_, index) => index % 2 === 0);
  return Math.max(...xs) - Math.min(...xs);
}

describe('prepareStepFiles', () => {
  it('makes a file for each step with a picture, named by its number, and lists the rest', () => {
    const files = prepareStepFiles(diagram(), FIXTURE_FONTS, subsetter, SAME);
    // A skipped step keeps its number: the file after it is step 3's.
    expect(files.files.map((file) => [file.number, file.fileStem])).toEqual([
      [1, 'Crane-step-01'],
      [3, 'Crane-step-03'],
      [4, 'Crane-step-04'],
    ]);
    expect(files.skipped).toEqual([2, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(files.missing).toEqual([]);
  });

  it('makes every file the canvas, and keeps one scale across a step or two of another size', () => {
    const files = prepareStepFiles(diagram(), FIXTURE_FONTS, subsetter, SAME);
    const [one, two] = [files.compose(0), files.compose(1)];
    for (const file of [one, two]) {
      expect(file.widthPt).toBeCloseTo(80 * PT_PER_MM, 3);
      expect(file.heightPt).toBeCloseTo(100 * PT_PER_MM, 3);
    }
    // The second sheet is two units across: twice the first, which is half its box.
    expect(sheetWidth(two.svg) / sheetWidth(one.svg)).toBeCloseTo(2, 2);
  });

  /** A sheet folded in half again and again, two steps at each size (paperScale: scene px per unit). */
  const halving = [100, 100, 200, 200, 400, 400].map((paperScale, index) =>
    cpStep(`step-${index}`, undefined, { ...scenePicture(`scene-${index}`), paperScale })
  );
  /** How large each file draws its paper and its model, against the first's; and the files. */
  function sized(steps: readonly DiagramStep[], options: Partial<StepFileOptions>) {
    const files = prepareStepFiles(
      insertSteps(createDiagram({ title: 'Crane', hanStyle: 'sc' }), steps, 0),
      FIXTURE_FONTS,
      subsetter,
      { ...SAME, ...options }
    );
    const scales = files.files.map((file) => file.mmPerUnit!);
    const widths = files.files.map((_, index) => sheetWidth(files.compose(index).svg));
    return {
      scales: scales.map((scale) => scale / scales[0]!),
      widths: widths.map((width) => width / widths[0]!),
    };
  }
  const near = (actual: number[], expected: number[]) => {
    expect(actual).toHaveLength(expected.length);
    expected.forEach((value, index) => expect(actual[index]).toBeCloseTo(value, 2));
  };

  it.each([true, false])('sizes the model as asked (one canvas: %s)', (sameSize) => {
    // Fill: every step as large as its box holds, however small its paper has become.
    near(sized(halving, { sameSize, modelSize: 'fill' }).widths, [1, 1, 1, 1, 1, 1]);
    // True to scale: half as wide each time it is halved, never zooming in.
    const truly = sized(halving, { sameSize, modelSize: 'true' });
    near(truly.scales, [1, 1, 1, 1, 1, 1]);
    near(truly.widths, [1, 1, 0.5, 0.5, 0.25, 0.25]);
    // As the pages: zooming in where the model has grown much smaller, one scale to each run.
    near(sized(halving, { sameSize, modelSize: 'diagram' }).scales, [1, 1, 2, 2, 4, 4]);
  });

  it('sizes one smaller step between larger ones by itself only where each fills its file', () => {
    const dip = [halving[0]!, halving[2]!, halving[1]!];
    near(sized(dip, { modelSize: 'fill' }).widths, [1, 1, 1]);
    // The pages' rule: no zoom in and straight out again.
    near(sized(dip, { modelSize: 'diagram' }).scales, [1, 1, 1]);
    near(sized(dip, { modelSize: 'true' }).scales, [1, 1, 1]);
  });

  it('prints the number and the instruction when asked, the instruction cut to its slot', () => {
    const files = prepareStepFiles(diagram(), FIXTURE_FONTS, subsetter, SAME);
    expect(files.cut).toEqual([3]);
    const document = parse(files.compose(1).svg);
    const texts = [...document.querySelectorAll('text')];
    expect(texts[0]!.textContent).toBe('3');
    expect(texts[1]!.querySelectorAll('tspan').length).toBeGreaterThanOrEqual(STEP_FILE_TEXT_LINES);
    expect(texts[1]!.textContent!.endsWith('…')).toBe(true);
    // Its fonts embedded, so it opens anywhere as it looks here.
    expect(document.querySelector('style')!.textContent).toContain('@font-face');

    const bare = prepareStepFiles(diagram(), FIXTURE_FONTS, subsetter, {
      ...SAME,
      number: false,
      text: false,
    });
    expect(parse(bare.compose(1).svg).querySelectorAll('text')).toHaveLength(0);
    expect(bare.cut).toEqual([]);
  });

  it('crops each file to its drawing, keeping the scale and the whole instruction', () => {
    const same = prepareStepFiles(diagram(), FIXTURE_FONTS, subsetter, SAME);
    const cropped = prepareStepFiles(diagram(), FIXTURE_FONTS, subsetter, {
      ...SAME,
      sameSize: false,
    });
    expect(cropped.cut).toEqual([]);
    const one = cropped.compose(0);
    // The one-unit sheet fills half the canvas's box: its file is narrower than the canvas.
    expect(one.widthPt).toBeLessThan(80 * PT_PER_MM - 1);
    expect(sheetWidth(one.svg)).toBeCloseTo(sheetWidth(same.compose(0).svg), 3);
    const long = parse(cropped.compose(1).svg).querySelectorAll('text')[1]!;
    expect(long.textContent!.endsWith('…')).toBe(false);
    // Every line inside the file.
    const viewBox = parse(cropped.compose(1).svg)
      .documentElement.getAttribute('viewBox')!
      .split(' ')
      .map(Number);
    const lastY = Math.max(
      ...[...long.querySelectorAll('tspan')].map((span) => Number(span.getAttribute('y')))
    );
    expect(lastY).toBeLessThan(viewBox[1]! + viewBox[3]!);
  });

  it('puts a cropped file’s number the gap over its sheet where the diagram’s numbers go by the drawing, else 1 mm over its drawing’s corner', () => {
    /** Step 1's number in its cropped file: how far left of its sheet's left edge, and over its top, mm. */
    const numberBySheet = (rule: DiagramStepNumberPlace) => {
      const files = prepareStepFiles(
        setPageSetup(diagram(), { stepNumbers: rule }),
        FIXTURE_FONTS,
        subsetter,
        { ...SAME, sameSize: false }
      );
      const svg = parse(files.compose(0).svg);
      const number = svg.querySelector('text tspan')!;
      expect(number.textContent).toBe('1');
      const sheet = svg.querySelector('polygon, path')!;
      const values = sheet
        .getAttribute(sheet.tagName === 'polygon' ? 'points' : 'd')!
        .match(/-?[\d.]+/g)!
        .map(Number);
      const xs = values.filter((_, index) => index % 2 === 0);
      const ys = values.filter((_, index) => index % 2 === 1);
      return {
        left: (Math.min(...xs) - Number(number.getAttribute('x'))) / PT_PER_MM,
        over: (Math.min(...ys) - Number(number.getAttribute('y'))) / PT_PER_MM,
      };
    };
    // By the drawing: on its sheet's left edge, the gap over its top edge — each less half the edge's pen.
    const byInk = numberBySheet('ink');
    expect(byInk.left).toBeGreaterThanOrEqual(0);
    expect(byInk.left).toBeLessThan(0.3);
    expect(byInk.over).toBeGreaterThan(NUMBER_INK_GAP_MM);
    expect(byInk.over).toBeLessThan(NUMBER_INK_GAP_MM + 0.3);
    // At the corner: over the corner of all it draws, as every file was before.
    const corner = numberBySheet('box');
    expect(corner.over).toBeGreaterThan(1);
    expect(corner.over).toBeLessThan(1.3);
  });

  it('runs each number into its instruction, in bold, where the diagram’s numbers go before their captions and the file prints both', () => {
    const caption = setPageSetup(diagram(), { stepNumberDisplay: 'caption' });
    const files = prepareStepFiles(caption, FIXTURE_FONTS, subsetter, SAME);
    const texts = [...parse(files.compose(0).svg).querySelectorAll('text')];
    // No number over the picture: the instruction alone, starting with its number.
    expect(texts).toHaveLength(1);
    expect(texts[0]!.textContent).toBe('1: Fold in half, then unfold.');
    const [number, words] = [...texts[0]!.querySelectorAll('tspan')];
    expect([number!.textContent, number!.getAttribute('font-weight')]).toEqual(['1:', '700']);
    expect(words!.getAttribute('font-weight')).toBeNull();
    // The canvas keeps no room over the picture for a number: the sheet is drawn larger.
    const apart = prepareStepFiles(diagram(), FIXTURE_FONTS, subsetter, SAME);
    expect(sheetWidth(files.compose(0).svg)).toBeGreaterThan(sheetWidth(apart.compose(0).svg));
    // Cropped, the whole instruction re-set to its drawing's width starts with its number too.
    const cropped = prepareStepFiles(caption, FIXTURE_FONTS, subsetter, {
      ...SAME,
      sameSize: false,
    });
    const long = [...parse(cropped.compose(1).svg).querySelectorAll('text')];
    expect(long).toHaveLength(1);
    expect(long[0]!.querySelector('tspan')!.textContent).toBe('3:');
    // An instruction left out: the number stands apart, where the diagram's rule puts it.
    const numberOnly = prepareStepFiles(caption, FIXTURE_FONTS, subsetter, {
      ...SAME,
      text: false,
    });
    expect(
      [...parse(numberOnly.compose(0).svg).querySelectorAll('text')].map((text) => text.textContent)
    ).toEqual(['1']);
  });

  it('prints a number the export asks for where the diagram hides its numbers: the export’s own choice', () => {
    const hidden = setPageSetup(diagram(), { stepNumberDisplay: 'hidden' });
    const files = prepareStepFiles(hidden, FIXTURE_FONTS, subsetter, SAME);
    const texts = [...parse(files.compose(0).svg).querySelectorAll('text')];
    expect(texts.map((text) => text.textContent)).toEqual(['1', 'Fold in half, then unfold.']);
  });

  it('draws annotated steps as large as their marks let them, every one inside its box, at any size (review)', () => {
    // Arrows standing over the top edge. A head is the pen's size on a large sheet and a share of its
    // arrow's chord on a small one, so how far it reaches past the sheet is known only at the scale it
    // is drawn at: measured at a card's, a 12 mm box draws them 0.4 and 1 mm past it.
    const over: DiagramStep = {
      ...cpStep('step-over'),
      annotations: [
        { id: 'v', kind: 'valley-arrow', from: [0.1, 0.02], to: [0.9, 0.02], bend: 0.3 },
      ],
    };
    const short: DiagramStep = {
      ...cpStep('step-short'),
      annotations: [
        { id: 's', kind: 'valley-arrow', from: [0.45, -0.05], to: [0.55, -0.05], bend: 0.6 },
      ],
    };
    const document = insertSteps(
      createDiagram({ title: 'Crane', hanStyle: 'sc' }),
      [over, short],
      0
    );
    for (const widthMm of [20, 200]) {
      // Cropped to what it draws, with nothing but the picture: a file is its drawing and the pad round it.
      const options: StepFileOptions = {
        ...SAME,
        sameSize: false,
        number: false,
        text: false,
        widthMm,
        heightMm: widthMm,
      };
      const box = pictureBoxOf(options).size;
      const files = prepareStepFiles(document, FIXTURE_FONTS, subsetter, options);
      const drawn = files.files.map((_, index) => {
        const [, , width, height] = parse(files.compose(index).svg)
          .documentElement.getAttribute('viewBox')!
          .split(' ')
          .map(Number);
        return { w: width! / PT_PER_MM - 2 * PAD_MM, h: height! / PT_PER_MM - 2 * PAD_MM };
      });
      for (const { w, h } of drawn) {
        expect(w, `${widthMm} mm`).toBeLessThanOrEqual(box + 0.02);
        expect(h, `${widthMm} mm`).toBeLessThanOrEqual(box + 0.02);
      }
      // And no smaller than that: the one that needs most room fills its box.
      expect(Math.max(...drawn.map(({ w, h }) => Math.max(w, h))), `${widthMm} mm`).toBeCloseTo(
        box,
        1
      );
    }
  });

  it('keeps a heavy pen’s glyphs on a canvas of one size, the paper drawn smaller rather than they be cut (review)', () => {
    // Glyphs either side of the paper, at the heaviest pen: more than half a 22 mm box.
    const glyphs: DiagramStep = {
      ...cpStep('step-glyphs'),
      annotations: [
        {
          id: 'r',
          kind: 'rotate',
          from: [1.3, 0.5],
          to: [1.3, 0.5],
          rotate: { amount: 'half', direction: 'cw' },
        },
        { id: 't', kind: 'turn-over', from: [-0.3, 0.5], to: [-0.3, 0.5], axis: 'vertical' },
      ],
    };
    const style = {
      style: {
        ...DEFAULT_PAPER_STYLE,
        arrows: { ...DEFAULT_PAPER_STYLE.arrows, width: PEN_WIDTH_RANGE.max },
      },
    };
    const document = {
      ...insertSteps(createDiagram({ title: 'Crane', hanStyle: 'sc' }), [glyphs], 0),
      style,
    };
    for (const size of [30, 40]) {
      const options: StepFileOptions = {
        ...SAME,
        number: false,
        text: false,
        widthMm: size,
        heightMm: size,
      };
      const files = prepareStepFiles(document, FIXTURE_FONTS, subsetter, options);
      const at = files.files[0]!.mmPerUnit!;
      const reach = pictureExtent(
        layoutPicture(glyphs, document.assets, style, { mmPerUnit: at })!,
        at
      );
      expect(reach.width, `${size} mm`).toBeLessThanOrEqual(size + 1e-3);
      expect(reach.height, `${size} mm`).toBeLessThanOrEqual(size + 1e-3);
      // A cropped file has no canvas to keep to: its paper as large as the box's floor allows.
      const cropped = prepareStepFiles(document, FIXTURE_FONTS, subsetter, {
        ...options,
        sameSize: false,
      });
      expect(cropped.files[0]!.mmPerUnit!).toBeGreaterThanOrEqual(at);
    }
  });

  it('never draws the paper smaller as a canvas of one size grows, nor under half its box’s fit for its marks (third review)', () => {
    // The glyphs either side of the paper at the heaviest pen, and a plain step drawn at the same scale.
    const glyphs: DiagramStep = {
      ...cpStep('step-glyphs'),
      annotations: [
        {
          id: 'r',
          kind: 'rotate',
          from: [1.3, 0.5],
          to: [1.3, 0.5],
          rotate: { amount: 'half', direction: 'cw' },
        },
        { id: 't', kind: 'turn-over', from: [-0.3, 0.5], to: [-0.3, 0.5], axis: 'vertical' },
      ],
    };
    const style = {
      style: {
        ...DEFAULT_PAPER_STYLE,
        arrows: { ...DEFAULT_PAPER_STYLE.arrows, width: PEN_WIDTH_RANGE.max },
      },
    };
    const document = {
      ...insertSteps(
        createDiagram({ title: 'Crane', hanStyle: 'sc' }),
        [glyphs, cpStep('step-plain')],
        0
      ),
      style,
    };
    let last = 0;
    for (let size = 20; size <= 40; size += 1) {
      const options: StepFileOptions = {
        ...SAME,
        number: false,
        text: false,
        widthMm: size,
        heightMm: size,
      };
      const at = prepareStepFiles(document, FIXTURE_FONTS, subsetter, options).files[0]!.mmPerUnit!;
      // Past the glyphs' own width the cap once dropped from 4.06 to 0.53 mm per unit: every file a dot.
      expect(at, `${size} mm`).toBeGreaterThanOrEqual(last * (1 - 1e-6));
      const boxFit = prepareStepFiles(document, FIXTURE_FONTS, subsetter, {
        ...options,
        sameSize: false,
      }).files[0]!.mmPerUnit!;
      expect(at / boxFit, `${size} mm`).toBeGreaterThanOrEqual(0.5 * (1 - 1e-3));
      last = at;
    }
  });

  it('keeps a glyph on a canvas of one size where its whole reach fits it, placed as the box places it (third review)', () => {
    // A turn-over over the top edge and a valley line off to the right: a reach that fits a 20 mm canvas,
    // but the paper kept in its box could not centre it, and the glyph was cut 0.62 mm at the top.
    const step: DiagramStep = {
      ...cpStep('step-1'),
      annotations: [
        { id: 'v', kind: 'valley-line', from: [1.147, 0.934], to: [1.04, 0.0996] },
        { id: 't', kind: 'turn-over', from: [0.38, -0.05], to: [0.38, -0.05], axis: 'horizontal' },
      ],
    };
    const style = {
      style: {
        ...DEFAULT_PAPER_STYLE,
        arrows: { ...DEFAULT_PAPER_STYLE.arrows, width: PEN_WIDTH_RANGE.max },
      },
    };
    const document = {
      ...insertSteps(createDiagram({ title: 'Crane', hanStyle: 'sc' }), [step], 0),
      style,
    };
    for (const size of [20, 22, 24]) {
      const options: StepFileOptions = {
        ...SAME,
        number: false,
        text: false,
        widthMm: size,
        heightMm: size,
      };
      const files = prepareStepFiles(document, FIXTURE_FONTS, subsetter, options);
      const box = pictureBoxOf(options);
      const placed = cellPicture(
        step,
        document.assets,
        document.style,
        { pictureMm: box, mmPerUnit: files.files[0]!.mmPerUnit, frameMm: null },
        's-',
        {
          hanStyle: 'sc',
          runs: estimateTextSetter.runs,
        }
      )!;
      const [top, bottom] = [
        placed.boundsPt.y / PT_PER_MM,
        (placed.boundsPt.y + placed.boundsPt.height) / PT_PER_MM,
      ];
      const [left, right] = [
        placed.boundsPt.x / PT_PER_MM,
        (placed.boundsPt.x + placed.boundsPt.width) / PT_PER_MM,
      ];
      expect(top, `${size} mm`).toBeGreaterThanOrEqual(-1e-3);
      expect(bottom, `${size} mm`).toBeLessThanOrEqual(size + 1e-3);
      expect(left, `${size} mm`).toBeGreaterThanOrEqual(-1e-3);
      expect(right, `${size} mm`).toBeLessThanOrEqual(size + 1e-3);
    }
  });

  it('puts the page’s white behind the drawing unless the file is to be transparent', () => {
    const files = prepareStepFiles(diagram(), FIXTURE_FONTS, subsetter, {
      ...SAME,
      transparent: false,
    });
    expect(parse(files.compose(0).svg).querySelector('svg > rect')?.getAttribute('fill')).toBe(
      '#ffffff'
    );
    expect(
      parse(
        prepareStepFiles(diagram(), FIXTURE_FONTS, subsetter, SAME).compose(0).svg
      ).querySelector('svg > rect')
    ).toBeNull();
  });

  it('makes no file of a turn between steps, numbering and padding by the steps alone (D22)', () => {
    const document = diagram();
    const nine = { ...document, steps: document.steps.slice(0, 9) };
    // A turn before step 2 and one after the last: ten entries, nine steps — one digit still.
    const turning = insertSteps(
      insertSteps(nine, [createTurn({ kind: 'turn-over', axis: 'vertical' })], 1),
      [createTurn({ kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } })],
      10
    );
    const files = prepareStepFiles(turning, FIXTURE_FONTS, subsetter, SAME);
    expect(files.files.map((file) => [file.number, file.fileStem])).toEqual([
      [1, 'Crane-step-1'],
      [3, 'Crane-step-3'],
      [4, 'Crane-step-4'],
    ]);
    expect(files.skipped).toEqual([2, 5, 6, 7, 8, 9]);
  });

  it('pads the number to the step count, and keeps a skipped step’s number for the next', () => {
    const document = diagram();
    const files = prepareStepFiles(
      { ...document, steps: document.steps.slice(0, 9) },
      FIXTURE_FONTS,
      subsetter,
      SAME
    );
    expect(files.files.map((file) => file.fileStem)).toEqual([
      'Crane-step-1',
      'Crane-step-3',
      'Crane-step-4',
    ]);
  });

  it('says how tall a canvas must be to leave a picture between the number and the text', () => {
    expect(stepFileMinHeightMm({ number: true, text: true })).toBeGreaterThan(
      stepFileMinHeightMm({ number: false, text: false })
    );
  });
});

describe('an enlarged step’s file (Revision 2)', () => {
  it('is its window, clipped to its frame, as its page cell draws it', () => {
    const crane = craneStep('S.none');
    const enlarged: DiagramStep = {
      ...crane,
      id: 'step-enlarged',
      zoom: { from: 'area-1', shape: 'circle', frame: { centre: [0.37, 0.13], radius: 0.13 } },
      annotatedPictureKey: crane.picture!.key,
    };
    const document = insertSteps(
      createDiagram({ title: 'Crane', hanStyle: 'sc' }),
      [crane, enlarged],
      0
    );
    const files = prepareStepFiles(document, FIXTURE_FONTS, subsetter, SAME);
    const [whole, window] = [files.compose(0).svg, files.compose(1).svg];
    expect(whole).not.toContain('zoom-clip');
    expect(window).toMatch(/<clipPath id="[^"]*zoom-clip"><circle /);
    // Only the paper near the window is drawn into it.
    const faces = (svg: string) => (svg.match(/<path d="M[^"]*Z" fill=/g) ?? []).length;
    expect(faces(window)).toBeLessThan(faces(whole));
  });

  it('ignores hand placement, which is the pages’ alone: an area pinned and moved makes the same files', () => {
    const crane = craneStep('S.none');
    const area = {
      id: 'area-1',
      kind: 'zoom' as const,
      from: [0.37, 0.13] as [number, number],
      to: [0.37, 0.13] as [number, number],
      radius: 0.13,
    };
    const zoom = {
      from: 'area-1',
      shape: 'circle' as const,
      frame: { centre: [0.37, 0.13] as [number, number], radius: 0.13 },
    };
    const key = crane.picture!.key;
    const composed = (place?: DiagramStepPlace) => {
      const steps: DiagramStep[] = [
        {
          ...crane,
          id: 'step-area',
          annotations: [area],
          annotatedPictureKey: key,
          ...(place ? { place } : {}),
        },
        {
          ...crane,
          id: 'step-enlarged',
          zoom,
          annotatedPictureKey: key,
          ...(place ? { place: { frame: place.frame, text: place.text } } : {}),
        },
      ];
      const files = prepareStepFiles(
        insertSteps(createDiagram({ title: 'Crane', hanStyle: 'sc' }), steps, 0),
        FIXTURE_FONTS,
        subsetter,
        SAME
      );
      return files.files.map((_, index) => files.compose(index).svg);
    };
    expect(
      composed({
        frame: [6, -3],
        number: [2, 1],
        picture: [-4, 2],
        text: [0, 5],
        scale: { mmPerUnit: 2 },
      })
    ).toEqual(composed());
  });

  /**
   * The crane with an area round its head, `radius` of its frame, and the step enlarged from it after it, its
   * files `options`: the window the enlarged step's file draws, and the one its page cell prints.
   */
  function enlargedAfterArea(radius: number, scale?: number, options: StepFileOptions = SAME) {
    const crane = craneStep('S.none');
    const area = {
      id: 'area-1',
      kind: 'zoom' as const,
      from: [0.37, 0.13] as [number, number],
      to: [0.37, 0.13] as [number, number],
      radius,
    };
    const zoom = {
      from: 'area-1',
      shape: 'circle' as const,
      frame: { centre: [0.37, 0.13] as [number, number], radius },
      ...(scale ? { scale } : {}),
    };
    const key = crane.picture!.key;
    const document = insertSteps(
      createDiagram({ title: 'Crane', hanStyle: 'sc' }),
      [
        { ...crane, id: 'step-area', annotations: [area], annotatedPictureKey: key },
        { ...crane, id: 'step-enlarged', zoom, annotatedPictureKey: key },
      ],
      0
    );
    const files = prepareStepFiles(document, FIXTURE_FONTS, subsetter, options);
    const box = pictureBoxOf(options);
    const [areaStep, enlarged] = stepsOf(document);
    const layoutSteps = diagramLayoutSteps(document);
    // The file's window: its circle's clip, which is its frame, as wide as the window it fills.
    const clip = /<clipPath id="[^"]*zoom-clip"><circle [^>]*\br="([\d.]+)"/.exec(
      files.compose(1).svg
    )!;
    const frameMm = (2 * Number(clip[1])) / PT_PER_MM;
    const pages = preparedPages(document, FIXTURE_FONTS, subsetter).layout.pages.flatMap(
      (page) => page.cells
    );
    const [areaCell, cell] = [
      pages.find((each) => each.stepId === 'step-area')!,
      pages.find((each) => each.stepId === 'step-enlarged')!,
    ];
    // The area as the area's own file draws it, and as its page cell prints it.
    const fileAreaMm =
      2 *
      radius *
      printedFrameMm(areaStep!, {}, document.style, {
        pictureMm: box,
        mmPerUnit: files.files[0]!.mmPerUnit,
        frameMm: null,
      })!;
    const pageAreaMm = 2 * radius * printedFrameMm(areaStep!, {}, document.style, areaCell)!;
    const fit = zoomFileFrameMm(document, layoutSteps[1]!, enlarged!, box, null)!;
    return {
      files,
      frameMm,
      pageFrameMm: cell.frameMm!,
      printed: cell.zoom!.printed,
      fileAreaMm,
      pageAreaMm,
      fit,
      box,
    };
  }

  it('draws its window as large as its page prints it — the page’s enlargement — and prints no arrow', () => {
    // Zach, 2026-10-07: the page's enlargement, not six times the area as the area's own file draws it.
    // Large files draw the area larger than the page does: six times that is not what the page prints.
    const small = enlargedAfterArea(0.02, undefined, { ...SAME, widthMm: 160, heightMm: 200 });
    expect(small.fileAreaMm).toBeGreaterThan(1.5 * small.pageAreaMm);
    // The page keeps each printed scale to six figures (`diagram-flow-packing.md`).
    expect(small.printed).toBeCloseTo(6, 4);
    expect(small.frameMm).toBeCloseTo(small.pageFrameMm, 2);
    expect(small.frameMm / small.pageAreaMm).toBeCloseTo(small.printed, 2);
    expect(Math.min(6 * small.fileAreaMm, small.fit) - small.frameMm).toBeGreaterThan(5);
    // A larger area: Fill fills the page's room, and the file draws it that size too, as far as its own box
    // holds it (a flow page packed large can print it larger than the file's box holds).
    const large = enlargedAfterArea(0.13);
    expect(large.frameMm).toBeCloseTo(Math.min(large.pageFrameMm, large.fit), 2);
    // Files are steps: no arrow between them.
    const arrow = paintEnlargeArrow({ x: 0, y: 0 }, 1, DEFAULT_DIAGRAM_STYLE)!.markup.match(
      /<path d="M ([-\d.]+ [-\d.]+)/
    )![1]!;
    expect(large.files.compose(1).svg).not.toContain(arrow);
  });

  it('prints its Size as its page does, and no larger than its file’s box holds', () => {
    const twice = enlargedAfterArea(0.05, 2);
    expect(twice.printed).toBeCloseTo(2, 4);
    expect(twice.frameMm).toBeCloseTo(twice.pageFrameMm, 2);
    expect(twice.frameMm / twice.pageAreaMm).toBeCloseTo(2, 2);
    // Where each step fills its file, so does an enlarged one, whatever its page prints.
    const filling = enlargedAfterArea(0.05, 2, { ...SAME, modelSize: 'fill' });
    expect(filling.fit).toBeGreaterThan(filling.pageFrameMm + 1);
    expect(filling.frameMm).toBeCloseTo(filling.fit, 2);
    // A small file: its box holds less than the page prints, and draws as large as it holds.
    const small = { ...SAME, widthMm: 40, heightMm: 70 };
    const held = enlargedAfterArea(0.13, undefined, small);
    expect(held.pageFrameMm).toBeGreaterThan(held.fit);
    expect(held.frameMm).toBeCloseTo(held.fit, 2);
  });
});
