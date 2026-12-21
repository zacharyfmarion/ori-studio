#!/usr/bin/env node
/**
 * Make the pictures the origami folding page shows (`apps/web/src/site/pages/FoldPage.tsx`).
 *
 * Nothing on that page is drawn by hand. Every picture is the Fold workspace's own work:
 * this drives a running dev server, replays a sequence in the real engine, and asks the
 * app's painter (`foldedPaneScene`, `creasePatternPaperScene`, `paperSceneToSvg`) for each
 * step, exactly as a step card or an exported step is painted. So when a fold starts
 * drawing differently, retaking the page is one command.
 *
 *   scripts/dev-server.sh start
 *   node scripts/capture-fold-page-figures.mjs --models <dir>            # http://localhost:5224
 *   node scripts/capture-fold-page-figures.mjs --models <dir> --port 5324
 *   node scripts/capture-fold-page-figures.mjs --only windows           # one part of it
 *   apps/web/scripts/gen-landing-images.sh                               # the responsive variants
 *
 * Five kinds of picture come out:
 *
 * - **The hero's two strips** (`fold-page/swan-folded.svg`, `swan-pattern.svg`): every step
 *   of a swan, the folded paper in one strip and its crease pattern in the other, one cell
 *   per step. The crease pattern is in the app's fold inks: mountain red, valley blue, and
 *   the creases its step made dashed. The page shows one cell at a time and fits each
 *   step's paper to its card, so the cell count, the cell's proportions and each paper's
 *   extent are constants there (`foldPageFigures.ts`); this prints them, and
 *   `foldPageFigures.test.ts` fails when the two disagree.
 * - **A fold as a diagram step** (`fold-page/<fold>.svg`): one fold as the Diagram workspace
 *   takes it, which is the step Send Step to Diagram adds: the paper before the fold with
 *   the fold's lines and arrows on it. Beside it, the paper the fold leaves, at one scale.
 *   Both are the Diagram's own pull and its own painter (`paintDiagramStep`), so a fold that
 *   starts arriving in a diagram differently is drawn differently here. Collapse is folded
 *   here, in a new document, since no fixture holds one this plain: three creases drawn on
 *   the flat sheet, which fold together into a waterbomb base.
 * - **Before and after** (`fold-page/repeat.svg`, `unfold.svg`, `import.svg`): what a verb
 *   does to a sequence, the paper before it and after it, at one scale. Unfold to step is
 *   made here too, in the workspace: the bird base returned to its starting sheet.
 * - **The workspace itself** (`landing/fold-page-*-{light,dark}.webp`): whole-window
 *   screenshots of a fold being made, in both themes, as `LandingFigure` shows them.
 * - **A published model** (`landing/fold-page-tree-card-{light,dark}.webp`,
 *   `fold-page/tree-card-diagram-page.webp`): FoxInTheClouds' Christmas Tree Card, shown
 *   with its designer's leave. The window is the Fold workspace on the last step of the
 *   card's sequence; the page is the first of its diagram, out of the app's own PDF export.
 *
 * The swan, the named folds and the screenshots replay fixtures that are in the repo
 * (`tests/fixtures/fold-examples`). The box, the fan and the card are models whose files
 * are not: `--models` names the folder that holds `box.osf`, `flapping_fan.osf` and
 * `treecard.osf`, and only their pictures are kept. A model whose file is not there is
 * skipped, and its pictures are left as they are.
 *
 * Needs `cwebp` (libwebp) for the screenshots, and `pdftoppm` (poppler) for the diagram page.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = path.join(repoRoot, 'tests/fixtures/fold-examples');
const vectorDir = path.join(repoRoot, 'apps/web/public/fold-page');
const windowDir = path.join(repoRoot, 'apps/web/public/landing');

function option(name) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? null : (process.argv[at + 1] ?? null);
}

const base = `http://localhost:${option('port') ?? '5224'}`;
const models = option('models');
const only = option('only');

/** 1728 × 972 at 2× is the 3456 × 1944 the other landing masters are. */
const VIEWPORT = { width: 1728, height: 972 };

/**
 * The page's paper: the built-in Diagram style, white on the front and blue on the back.
 * One look for every picture on the page, whatever the document it came from keeps.
 */
const PAGE_STYLE = {
  version: 1,
  paper: { front: '#ffffff', back: '#6986b5' },
  edges: { width: 0.5, color: '#231f20', dash: null, cap: 'butt' },
  mountainFolds: { width: 0.25, color: '#231f20', dash: null, cap: 'butt' },
  valleyFolds: { width: 0.25, color: '#231f20', dash: null, cap: 'butt' },
  mountainDiagramCreases: { width: 0.75, color: '#231f20', dash: [8, 2, 1, 2], cap: 'butt' },
  valleyDiagramCreases: { width: 0.75, color: '#231f20', dash: [4, 2], cap: 'butt' },
  foldsAsEdges: false,
  auxCreases: { visible: true, pen: { width: 0.25, color: '#231f20', dash: null, cap: 'butt' } },
  arrows: { width: 0.75, color: '#231f20', dash: null, cap: 'round' },
  erode: 0.005,
  light: { enabled: true, azimuth: 322.19347, elevation: 42.80915 },
};

/**
 * How heavy a fold already made is on a crease pattern, in pt. A crease pattern is told
 * apart by colour, where the folded paper is all one black: its folds are the app's own
 * inks, mountain red and valley blue, and the creases a step makes are those inks dashed,
 * as the Default style draws a Fold step (`DEFAULT_PAPER_STYLE`, read where the steps are
 * painted). Only the widths are this page's: a step's own creases keep `PAGE_STYLE`'s, and
 * a fold already made is as heavy as the paper's edge, since a hairline loses its colour.
 */
const PATTERN_FOLD_WIDTH = 0.5;

/**
 * One fold each, as `[file, step]`: the step's place in its file, the first 1. Each is drawn
 * as the Diagram step it makes, beside the paper it leaves.
 */
const NAMED_FOLDS = {
  'inside-reverse': ['swivel-on-edge', 3],
  'outside-reverse': ['kite-outside-reverse', 5],
  squash: ['petal-fold', 3],
  petal: ['petal-fold', 8],
  'rabbit-ear': ['rabbit-ear-precreased', 6],
  crimp: ['crimp', 2],
  swivel: ['swivel-on-edge', 7],
};

/**
 * Collapse: three creases drawn on the flat sheet, both diagonals as valleys and the line
 * across its middle as a mountain, which fold together into a waterbomb base. `held` is
 * the paper that stays where it is, the lower triangle, so the base lands point up.
 */
const COLLAPSE = {
  lines: [
    { a: [0, 0], b: [1, 1], to: 'valley' },
    { a: [0, 1], b: [1, 0], to: 'valley' },
    { a: [0, 0.5], b: [1, 0.5], to: 'mountain' },
  ],
  held: [0.5, 0.2],
};

/**
 * What a verb does to a sequence, from the models' folder, as `[file, [state, picture],
 * [state, picture]]`: the two pictures of its pair. A state is its step's place in the
 * file, the sheet 0, and a picture one of the two the workspace keeps of a state, the
 * folded paper or its crease pattern. A Repeat on the box, as the paper before it and
 * after; and the crease pattern the fan imports, in the fold inks as the hero draws one,
 * beside the pleats the paper folds into along it.
 */
const MODEL_FOLDS = {
  repeat: ['box', [3, 'folded'], [4, 'folded']],
  import: ['flapping_fan', [12, 'pattern'], [12, 'folded']],
};

/** The swan the hero folds: a kite base, its point outside-reversed twice. */
const SWAN = 'kite-outside-reverse';

/**
 * The Fold workspace in a context of its own, on the new document it opens with: a square,
 * front side up, nothing folded. An app that has never held another document has no
 * unsaved-changes prompt, and nothing of the last one left in a pane.
 */
async function openWorkspace(browser, theme = 'light', scale = 1) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: scale,
    colorScheme: theme,
  });
  const page = await context.newPage();
  // Without the File System Access picker the app falls back to a file input, which is
  // the one a script can answer.
  await page.addInitScript(() => {
    delete window.showOpenFilePicker;
  });
  await page.goto(`${base}/fold`, { waitUntil: 'load' });
  await page.getByRole('banner').getByRole('button', { name: 'Fold' }).waitFor();
  await page.waitForTimeout(2500);
  return { context, page };
}

/** The workspace with `file` opened in it, through File, Open. */
async function openDocument(browser, file, theme = 'light', scale = 1) {
  const { context, page } = await openWorkspace(browser, theme, scale);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('banner').getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: /^Open/ }).first().click();
  await (await chooser).setFiles(file);
  await page.waitForTimeout(3000);
  return { context, page };
}

/**
 * Wait, in the page, until the sequence has replayed: the sheet and every step landed, or
 * broken. The engine is held for the life of the page, since a script reads steps that no
 * pane on screen may be showing.
 */
function replayed(page) {
  return page.evaluate(async () => {
    const { foldSession } = await import('/src/store/workspaceStore/foldSession.ts');
    const session = foldSession();
    if (!session.store.getState().live) window.__foldPageHold = session.retain();
    const deadline = Date.now() + 120_000;
    for (;;) {
      const snapshot = session.store.getState();
      const waiting =
        snapshot.sheet.status === 'pending' ||
        [...snapshot.nodes.values()].some((node) => node.status === 'pending');
      if (!waiting) return;
      if (Date.now() > deadline) throw new Error('The sequence did not finish replaying.');
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  });
}

/**
 * Every state of the open sequence, painted: the sheet, then each step. Runs in the page,
 * on the app's own modules, so the picture is the one the workspace would paint.
 */
async function paintSteps(page) {
  await replayed(page);
  return page.evaluate(
    async ({ style, foldWidth }) => {
      const { useWorkspaceStore } = await import('/src/store/workspaceStore/store.ts');
      const { foldSession } = await import('/src/store/workspaceStore/foldSession.ts');
      const { FOLD_SCENE_QUERY } = await import('/src/fold/session/foldStateQueries.ts');
      const scenes = await import('/src/fold/canvas/foldPaneScenes.ts');
      const { paperSceneToSvg } = await import('/src/lib/paper/paperSvg.ts');
      const { PAPER_STYLE_POLICIES, surfacePaperStyle } =
        await import('/src/lib/paper/paperStyleResolve.ts');
      const { DEFAULT_PAPER_STYLE } = await import('/src/lib/paper/paperStyle.ts');
      const { isPlacedFoldScene } = await import('/src/fold/engine/foldEngineWire.ts');
      const session = foldSession();
      const sequence = useWorkspaceStore.getState().foldSequences?.[0];
      if (!sequence) throw new Error('The file has no Fold sequence.');
      const { steps } = sequence.document;
      const pens = surfacePaperStyle(style, PAPER_STYLE_POLICIES.fold);
      // The crease pattern's folds in the app's own inks and dashes, at this page's widths.
      const app = DEFAULT_PAPER_STYLE;
      const patternPens = surfacePaperStyle(
        {
          ...style,
          mountainFolds: { ...app.mountainFolds, width: foldWidth },
          valleyFolds: { ...app.valleyFolds, width: foldWidth },
          mountainDiagramCreases: {
            ...app.mountainDiagramCreases,
            width: style.mountainDiagramCreases.width,
          },
          valleyDiagramCreases: {
            ...app.valleyDiagramCreases,
            width: style.valleyDiagramCreases.width,
          },
        },
        PAPER_STYLE_POLICIES.fold
      );
      const display = scenes.FOLD_PANE_DISPLAY_DEFAULT;
      // The sheet's longer side 60 mm on every picture, so one sequence's steps share a scale.
      const sheetPage = {
        sheet: { mm: 60 },
        paddingMm: 1,
        background: null,
        keepHiddenFaces: false,
      };
      const painted = [];
      for (const id of [null, ...steps.map((step) => step.id)]) {
        const snapshot = session.store.getState();
        const node = id === null ? snapshot.sheet : snapshot.nodes.get(id);
        if (!node || node.status === 'broken' || !node.summary)
          throw new Error(`Step ${painted.length} did not land.`);
        const answer = await session.withNode(id, FOLD_SCENE_QUERY);
        if (answer.status !== 'answered') throw new Error(`Step ${painted.length} has no scene.`);
        const scene = answer.value;
        if (isPlacedFoldScene(scene))
          throw new Error(`Step ${painted.length} is 3D, which this page's strips do not draw.`);
        const pattern = scenes.creasePatternPaperScene(scene, {
          display,
          sheet: node.summary.sheet,
          step: node.summary.step,
        });
        painted.push({
          kind: id === null ? 'sheet' : steps.find((step) => step.id === id).op.kind,
          folded: paperSceneToSvg(
            scenes.foldedPaneScene(scene, display, undefined, null),
            pens,
            sheetPage,
            'sheet'
          ).svg,
          pattern: paperSceneToSvg(pattern, patternPens, sheetPage, 'sheet').svg,
        });
      }
      return painted;
    },
    { style: PAGE_STYLE, foldWidth: PATTERN_FOLD_WIDTH }
  );
}

/**
 * How large a fold's Diagram step is painted: the longer side of its paper, in mm. A page
 * prints a step at the size its cell gives it, with its pens and arrowheads at their print
 * weight, and a card on the folding page is about this large on a desktop screen. A step
 * card in the Diagram workspace is 50 mm, and drawn this small its dashes thin to hairlines.
 */
const STEP_PRINT_MM = 36;

/**
 * A step of the open sequence as the Diagram workspace takes it, and the paper it leaves.
 *
 * The step is what Send Step to Diagram adds: the paper before the fold, with the fold's
 * lines and arrows as its marks. It is pulled by the Diagram's own pull
 * (`captureFoldTarget`), made a step as a pull makes one (`sentStep`), and painted as a card
 * or a page paints a step: its picture less the lines its marks are drawn along, then the
 * marks. The paper after the fold is the same pull at the other moment, at the scale of the
 * paper before it. `at` is the step's place in the file, the first 1; null is the last.
 */
async function paintDiagramStep(page, at = null) {
  await replayed(page);
  return page.evaluate(
    async ({ style, at, printMm }) => {
      const { foldSession } = await import('/src/store/workspaceStore/foldSession.ts');
      const pull = await import('/src/diagram/fold/foldPull.ts');
      const { sentStep } = await import('/src/diagram/document/diagramDocument.ts');
      const paint = await import('/src/diagram/pictures/paintDiagramStep.ts');
      const { storedScene } = await import('/src/diagram/pictures/storedScene.ts');
      const { linesUnderMarks } = await import('/src/diagram/annotate/linesUnderMarks.ts');
      const { paintAnnotations } = await import('/src/diagram/annotate/paintAnnotations.ts');
      const { viewGeometry, viewOfStep } = await import('/src/diagram/zoom/stepView.ts');
      const { DEFAULT_PAPER_SIZE_MM } = await import('/src/lib/paper/paperPage.ts');
      const i18n = (await import('/src/i18n/index.ts')).default;
      const session = foldSession();
      const sequence = session.store.getState().sequence;
      if (!sequence) throw new Error('The document has no Fold sequence.');
      const node = at === null ? sequence.steps.at(-1) : sequence.steps[at - 1];
      const named = at === null ? 'The last step' : `Step ${at}`;
      if (!node) throw new Error(`${named} is not in the sequence.`);
      const diagramStyle = { style };
      const assets = {};
      // The step a pull makes of the fold at a moment: its picture and, before it folds, its marks.
      const pulled = async (moment) => {
        const target = { kind: 'step', step: node.id, moment };
        const captured = await pull.captureFoldTarget(
          session,
          sequence.id,
          target,
          pull.foldPullRender(sequence, sequence.id, target),
          { t: i18n.t.bind(i18n), style: diagramStyle }
        );
        const sent = pull.sentFoldStep(captured);
        if (!sent) throw new Error(`${named} could not be drawn as a Diagram step.`);
        return sentStep(sent).step;
      };
      const before = await pulled('before');
      const after = await pulled('after');
      const longer = (shown) => {
        const { minX, minY, maxX, maxY } = storedScene(shown.picture).bounds;
        return Math.max(maxX - minX, maxY - minY);
      };
      const share = printMm / DEFAULT_PAPER_SIZE_MM;
      const source = paint.sourceUnderMarks(
        paint.stepPictureSource(before, assets),
        linesUnderMarks(before, assets, diagramStyle)
      );
      const step = paint.paintSource(source, diagramStyle, undefined, share);
      // A painter fits every picture's longer side to one size; here the paper keeps its scale across the fold.
      const result = paint.paintSource(
        paint.stepPictureSource(after, assets),
        diagramStyle,
        undefined,
        (share * longer(after)) / longer(before)
      );
      if (!step || !result) throw new Error(`${named} has no picture to paint.`);
      // The marks are compiled at the size the paper is drawn, as a page compiles them: their pens at print weight.
      const marks = paintAnnotations(
        before.annotations,
        step.frame,
        Math.max(step.frame.width, step.frame.height),
        diagramStyle,
        viewGeometry(viewOfStep(before), assets, diagramStyle).layers
      );
      const drawn = ({ svg, widthPx, heightPx, frame }) => ({
        svg,
        width: widthPx,
        height: heightPx,
        frame,
      });
      return {
        step: { ...drawn(step), marks: marks?.markup ?? '', reach: marks?.bounds ?? null },
        result: { ...drawn(result), marks: '', reach: null },
        kinds: before.annotations.map((mark) => mark.kind),
      };
    },
    { style: PAGE_STYLE, at, printMm: STEP_PRINT_MM }
  );
}

/** A painted picture: its size in pt, and what is inside its `<svg>`. */
function picture(svg) {
  const read = svg.match(
    /<svg[^>]*\swidth="([\d.]+)pt"\sheight="([\d.]+)pt"[^>]*>([\s\S]*)<\/svg>\s*$/
  );
  if (!read) throw new Error('A painted picture was not the SVG this expects.');
  return { width: Number(read[1]), height: Number(read[2]), body: read[3].trim() };
}

const round = (value) => Number(value.toFixed(2));

/** `shown` placed at `x`, `y`, drawn `scale` times its size. */
function placed(shown, x, y, scale = 1) {
  return (
    `<svg x="${round(x)}" y="${round(y)}" width="${round(shown.width * scale)}" ` +
    `height="${round(shown.height * scale)}" viewBox="0 0 ${shown.width} ${shown.height}">` +
    `${shown.body}</svg>`
  );
}

function svgFile(width, height, body) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${width} ${height}">\n${body}\n</svg>\n`
  );
}

/** Every picture in a cell of its own, side by side, each in the middle of its cell. */
function strip(svgs) {
  const shown = svgs.map(picture);
  const cellWidth = Math.ceil(Math.max(...shown.map((one) => one.width)));
  const cellHeight = Math.ceil(Math.max(...shown.map((one) => one.height)));
  const cells = shown.map((one, at) =>
    placed(one, at * cellWidth + (cellWidth - one.width) / 2, (cellHeight - one.height) / 2)
  );
  return {
    svg: svgFile(cellWidth * shown.length, cellHeight, cells.join('\n')),
    cells: shown.length,
    cellWidth,
    cellHeight,
    /** Each picture's longer side, which is what the page fits to a step's card. */
    extents: shown.map((one) => Math.ceil(Math.max(one.width, one.height))),
  };
}

const PAIR = { width: 420, height: 190, gap: 44 };

/** The arrow from one picture of a pair to the next: it starts where the first ends, at `from`. */
function arrowBetween(from, middle) {
  const start = from + 12;
  const end = from + PAIR.gap - 12;
  return (
    `<path d="M${round(start)},${round(middle)}H${round(end)}M${round(end - 5)},${round(middle - 4.5)}` +
    `L${round(end)},${round(middle)}L${round(end - 5)},${round(middle + 4.5)}" fill="none" ` +
    `stroke="#8c8480" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`
  );
}

/** The paper before a verb and after it, at one scale, an arrow between them. */
function beforeAndAfter(beforeSvg, afterSvg) {
  const before = picture(beforeSvg);
  const after = picture(afterSvg);
  const scale = Math.min(
    (PAIR.width - PAIR.gap) / (before.width + after.width),
    PAIR.height / Math.max(before.height, after.height)
  );
  const used = (before.width + after.width) * scale + PAIR.gap;
  const left = (PAIR.width - used) / 2;
  const middle = PAIR.height / 2;
  return svgFile(
    PAIR.width,
    PAIR.height,
    [
      placed(before, left, middle - (before.height * scale) / 2, scale),
      arrowBetween(left + before.width * scale, middle),
      placed(
        after,
        left + before.width * scale + PAIR.gap,
        middle - (after.height * scale) / 2,
        scale
      ),
    ].join('\n')
  );
}

/**
 * A painted step as a box to place: its picture with its marks drawn over it, and where
 * the middle of its paper is. A mark can reach past the picture, as an arrow that starts
 * off the paper does, and the box grows to hold it, as a step's own file does.
 */
function drawing({ svg, width, height, frame, marks, reach }) {
  const left = Math.min(0, reach?.x ?? 0);
  const top = Math.min(0, reach?.y ?? 0);
  const right = Math.max(width, reach ? reach.x + reach.width : 0);
  const bottom = Math.max(height, reach ? reach.y + reach.height : 0);
  return {
    width: right - left,
    height: bottom - top,
    middle: frame.y + frame.height / 2 - top,
    viewBox: [left, top, right - left, bottom - top].map(round).join(' '),
    // The picture is nested whole, at the origin and its own size; the marks are in its px.
    body: `${svg.replace(/^\s*<\?xml[^>]*\?>\s*/, '').trim()}\n${marks}`,
  };
}

/** A {@link drawing} with its corner at `x`, `y`, drawn `scale` times its size. */
function placedDrawing(shown, x, y, scale) {
  return (
    `<svg x="${round(x)}" y="${round(y)}" width="${round(shown.width * scale)}" ` +
    `height="${round(shown.height * scale)}" viewBox="${shown.viewBox}">${shown.body}</svg>`
  );
}

/**
 * A fold as a diagram draws it, then the paper it leaves: the step, an arrow, the result,
 * at one scale. The two papers share a middle line, whatever a step's marks reach past its
 * paper, so the room above and below is measured from there.
 */
function stepAndResult(painted) {
  const step = drawing(painted.step);
  const result = drawing(painted.result);
  const above = Math.max(step.middle, result.middle);
  const below = Math.max(step.height - step.middle, result.height - result.middle);
  const scale = Math.min(
    (PAIR.width - PAIR.gap) / (step.width + result.width),
    PAIR.height / (above + below)
  );
  const left = (PAIR.width - (step.width + result.width) * scale - PAIR.gap) / 2;
  const middle = (PAIR.height - (above + below) * scale) / 2 + above * scale;
  return svgFile(
    PAIR.width,
    PAIR.height,
    [
      placedDrawing(step, left, middle - step.middle * scale, scale),
      arrowBetween(left + step.width * scale, middle),
      placedDrawing(
        result,
        left + step.width * scale + PAIR.gap,
        middle - result.middle * scale,
        scale
      ),
    ].join('\n')
  );
}

function write(name, svg) {
  writeFileSync(path.join(vectorDir, name), svg);
  console.log(`  fold-page/${name}  ${(svg.length / 1024).toFixed(1)} KB`);
}

async function paintedFile(browser, file) {
  const { context, page } = await openDocument(browser, file);
  try {
    return await paintSteps(page);
  } finally {
    await context.close();
  }
}

async function capturePairs(browser, folder, folds) {
  const painted = new Map();
  for (const [name, [file, ...sides]] of Object.entries(folds)) {
    if (!painted.has(file))
      painted.set(file, await paintedFile(browser, path.join(folder, `${file}.osf`)));
    const steps = painted.get(file);
    const [first, second] = sides.map(([state, shown]) => steps[state][shown]);
    write(`${name}.svg`, beforeAndAfter(first, second));
  }
}

/** Each named fold as its Diagram step and the paper it leaves, a document open per file. */
async function captureNamedFolds(browser) {
  const open = new Map();
  try {
    for (const [name, [file, at]] of Object.entries(NAMED_FOLDS)) {
      if (!open.has(file))
        open.set(file, await openDocument(browser, path.join(fixtures, `${file}.osf`)));
      const painted = await paintDiagramStep(open.get(file).page, at);
      write(`${name}.svg`, stepAndResult(painted));
      console.log(`    marks: ${painted.kinds.join(', ')}`);
    }
  } finally {
    for (const { context } of open.values()) await context.close();
  }
}

/** One step folded from the step on screen and added to the sequence, which then replays. */
async function fold(page, op) {
  const outcome = await page.evaluate(async (asked) => {
    const { foldSession } = await import('/src/store/workspaceStore/foldSession.ts');
    return (await foldSession().commitStep(asked)).status;
  }, op);
  if (outcome !== 'committed') throw new Error(`A ${op.kind} step was not folded: ${outcome}.`);
  await replayed(page);
}

/**
 * Collapse, made as a reader would make it, on the square a new document opens with: the
 * creases drawn as the tool holds its new lines (`collapseNewLists`), then the tool's own
 * two questions to the engine, which are whether these creases fold (`collapseOpen`) and
 * what step their first layer order makes (`collapseOp`). Drawn like every other fold.
 */
async function captureCollapse(browser) {
  const { context, page } = await openWorkspace(browser);
  try {
    await replayed(page);
    const op = await page.evaluate(async ({ lines, held }) => {
      const { foldSession } = await import('/src/store/workspaceStore/foldSession.ts');
      const { collapseNewLists } =
        await import('/src/fold/creaseCollapse/creaseCollapseStretches.ts');
      const session = foldSession();
      const named = {
        creases: [],
        ...collapseNewLists(lines.map((line) => ({ ...line, letter: line.to }))),
      };
      const opened = await session.withCursor((engine, state) =>
        engine.collapseOpen(state, named, undefined, held)
      );
      if (opened.status !== 'answered' || opened.value.status !== 'ok')
        throw new Error(`The creases did not collapse: ${JSON.stringify(opened)}`);
      const { import: handle, components } = opened.value;
      const made = await session.withCursor((engine) =>
        engine.collapseOp(
          handle,
          components.map(() => 0)
        )
      );
      if (made.status !== 'answered' || made.value.status !== 'ok')
        throw new Error(`The collapse made no step: ${JSON.stringify(made)}`);
      return made.value.op;
    }, COLLAPSE);
    await fold(page, op);
    const painted = await paintDiagramStep(page);
    write('collapse.svg', stepAndResult(painted));
    console.log(`    marks: ${painted.kinds.join(', ')}`);
  } finally {
    await context.close();
  }
}

async function captureSwan(browser) {
  const steps = await paintedFile(browser, path.join(fixtures, `${SWAN}.osf`));
  const folded = strip(steps.map((step) => step.folded));
  const pattern = strip(steps.map((step) => step.pattern));
  write('swan-folded.svg', folded.svg);
  write('swan-pattern.svg', pattern.svg);
  console.log(
    `  swan: ${folded.cells} cells; folded ${folded.cellWidth} × ${folded.cellHeight}, ` +
      `pattern ${pattern.cellWidth} × ${pattern.cellHeight} (foldPageFigures.ts)`
  );
  console.log(`  swan steps: ${steps.map((step) => step.kind).join(', ')}`);
  console.log(`  swan extents: ${folded.extents.join(', ')}`);
}

/**
 * Unfold to step, made as a reader would make it: the bird base returned to its starting
 * sheet through the tool, then painted like every other step.
 */
async function captureUnfold(browser, work) {
  const { context, page } = await openDocument(browser, birdBaseFile(work));
  try {
    await page.getByRole('button', { name: 'Unfold to step…' }).click();
    await page.getByRole('combobox', { name: 'Return to' }).click();
    await page.getByRole('option', { name: 'Starting sheet' }).click();
    await page.getByText('Unfold to the starting sheet, keeping all creases.').first().waitFor();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1500);
    const steps = await paintSteps(page);
    write('unfold.svg', beforeAndAfter(steps.at(-2).folded, steps.at(-1).folded));
  } finally {
    await context.close();
  }
}

/**
 * The bird base fixture, kept in the page's paper so the window shows the same blue. Given
 * `steps`, the file ends after that many and is left on the last of them, as one saved
 * there would be: its fifth step makes the preliminary base.
 */
function birdBaseFile(work, steps = null) {
  const document = JSON.parse(readFileSync(path.join(fixtures, 'petal-fold.osf'), 'utf8'));
  const sequence = document.workspace.foldSequences[0];
  const kept = sequence.document ?? sequence;
  kept.style = { style: PAGE_STYLE };
  if (steps !== null) {
    kept.steps = kept.steps.slice(0, steps);
    const ids = new Set(kept.steps.map((step) => step.id));
    const view = document.workspace.viewState.fold;
    view.cursor = kept.steps.at(-1).id;
    view.activeChild = Object.fromEntries(
      Object.entries(view.activeChild).filter(([, child]) => ids.has(child))
    );
  }
  const file = path.join(work, steps === null ? 'bird-base.osf' : 'preliminary-base.osf');
  writeFileSync(file, JSON.stringify(document));
  return file;
}

async function settle(page, ms = 1200) {
  await page.waitForTimeout(ms);
  // Off every control, so no button is caught hovered and no tooltip is open.
  await page.mouse.move(1000, 18);
  await page.waitForTimeout(300);
}

async function saveWindow(page, work, name, theme) {
  const png = path.join(work, `${name}-${theme}.png`);
  await page.screenshot({ path: png });
  execFileSync('cwebp', [
    '-quiet',
    '-q',
    '92',
    '-m',
    '6',
    '-sharp_yuv',
    png,
    '-o',
    path.join(windowDir, `${name}-${theme}.webp`),
  ]);
  console.log(`  landing/${name}-${theme}.webp`);
}

/** A pick the pane takes: the pointer arrives, rests on the landmark, then clicks. */
async function pick(page, x, y) {
  await page.mouse.move(x - 8, y - 8);
  await page.mouse.move(x, y, { steps: 5 });
  await page.waitForTimeout(350);
  await page.mouse.click(x, y);
  await page.waitForTimeout(700);
}

/**
 * A valley fold on the preliminary base, caught before it lands: the open corner picked,
 * then the closed one, so the fold is located and the tool is asking which layers move.
 * Then the same fold stopped part way, which stands the flap up. The base is the last step
 * of its file, so the fold is the next step of the sequence and the strip ends on it.
 */
async function captureWindows(browser, work, theme) {
  const { context, page } = await openDocument(browser, birdBaseFile(work, 5), theme, 2);
  await page.locator('button', { hasText: /^4Squash$/ }).click();
  await page.waitForTimeout(1500);

  // The folded pane fits the sheet to 70% of its shorter side, its middle on the pane's.
  const pane = await page.getByLabel(/^The folded form/).boundingBox();
  const middle = { x: pane.x + pane.width / 2, y: pane.y + pane.height / 2 };
  const half = (0.7 * Math.min(pane.width, pane.height)) / 2;
  // The base lies on the sheet's lower right quarter: its open corner is the sheet's, its closed one the middle.
  await pick(page, middle.x + half, middle.y + half);
  await pick(page, middle.x, middle.y);
  await page.getByText('Pick which layers move.').waitFor();
  await settle(page, 1500);
  await saveWindow(page, work, 'fold-page-tool', theme);

  await page.getByRole('slider', { name: 'Fold angle' }).focus();
  for (let degree = 180; degree > 105; degree -= 1) await page.keyboard.press('ArrowLeft');
  await settle(page, 3000);
  await saveWindow(page, work, 'fold-page-angle', theme);
  await context.close();
}

/**
 * The Christmas Tree Card, in the paper its diagram is drawn in: green, white on the back.
 * The file keeps that style on its diagram, and its sequence in the Fold workspace's own.
 */
function treeCardFile(work, folder) {
  const document = JSON.parse(readFileSync(path.join(folder, 'treecard.osf'), 'utf8'));
  const { style } = document.workspace.diagrams[0].style;
  const sequence = document.workspace.foldSequences[0];
  (sequence.document ?? sequence).style = { style };
  const file = path.join(work, 'tree-card.osf');
  writeFileSync(file, JSON.stringify(document));
  return { file, paper: [style.paper.front, style.paper.back] };
}

/** The strip's own height of the pane's foot, where the zoom bar floats over the paper. */
const PANE_FOOT = 60;

/**
 * Where the folded paper is in its pane, in CSS px: the box of every pixel in one of the
 * paper's two colours. A flat state is painted in exactly those, and no theme's pane is
 * either of them, so this finds the paper wherever the camera left it.
 */
async function paperBox(page, pane, paper) {
  const clip = { x: pane.x, y: pane.y, width: pane.width, height: pane.height - PANE_FOOT };
  const png = (await page.screenshot({ clip })).toString('base64');
  const box = await page.evaluate(
    async ({ png, paper }) => {
      const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      const inks = paper.map((hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)));
      let [left, top, right, bottom] = [image.width, image.height, -1, -1];
      for (let y = 0; y < image.height; y += 1) {
        for (let x = 0; x < image.width; x += 1) {
          const at = (y * image.width + x) * 4;
          if (!inks.some(([r, g, b]) => data[at] === r && data[at + 1] === g && data[at + 2] === b))
            continue;
          if (x < left) left = x;
          if (x > right) right = x;
          if (y < top) top = y;
          if (y > bottom) bottom = y;
        }
      }
      return right < 0
        ? null
        : { left, top, right: right + 1, bottom: bottom + 1, across: image.width };
    },
    { png, paper }
  );
  if (!box) throw new Error('The folded pane shows no paper.');
  const scale = box.across / clip.width;
  return {
    x: clip.x + box.left / scale,
    y: clip.y + box.top / scale,
    width: (box.right - box.left) / scale,
    height: (box.bottom - box.top) / scale,
  };
}

/**
 * Bring the folded paper to the middle of its pane and up to `share` of it, as a reader
 * would: a drag, which pans a flat state, then a pinch about the middle. The pinch is
 * spent in two goes, the second at the rate the first one turned out to have, so the
 * picture does not depend on how fast the app's pinch is.
 */
async function framePaper(page, pane, paper, share = 0.86) {
  const clear = { width: pane.width, height: pane.height - PANE_FOOT };
  const middle = { x: pane.x + clear.width / 2, y: pane.y + clear.height / 2 };
  const from = await paperBox(page, pane, paper);
  const held = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  await page.mouse.move(held.x, held.y);
  await page.mouse.down();
  await page.mouse.move(middle.x, middle.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);

  const wanted = share * Math.min(clear.width / from.width, clear.height / from.height);
  const pinch = async (delta) => {
    await page.keyboard.down('Control');
    for (let left = Math.abs(delta); left > 1e-3; left -= 4) {
      await page.mouse.wheel(0, -Math.sign(delta) * Math.min(4, left));
      await page.waitForTimeout(40);
    }
    await page.keyboard.up('Control');
    await page.waitForTimeout(500);
  };
  // Most of the way first, so the second go only corrects.
  const first = Math.log(wanted) / 0.02;
  await pinch(first);
  const part = (await paperBox(page, pane, paper)).height / from.height;
  if (!(part > 1)) throw new Error('A pinch on the folded pane did not zoom it.');
  await pinch((Math.log(wanted / part) * first) / Math.log(part));
  const box = await paperBox(page, pane, paper);
  const off = Math.hypot(box.x + box.width / 2 - middle.x, box.y + box.height / 2 - middle.y);
  const size = box.height / from.height / wanted;
  if (off > 4 || Math.abs(size - 1) > 0.02)
    throw new Error(
      `The paper is ${off.toFixed(1)} px off the middle at ${size.toFixed(3)} of its size.`
    );
}

/**
 * The Fold workspace on the card's last step: the end of the strip, the finished card and
 * the crease pattern its sequence made.
 */
async function captureTreeCardWindow(browser, work, folder, theme) {
  const { file, paper } = treeCardFile(work, folder);
  const { context, page } = await openDocument(browser, file, theme, 2);
  try {
    // The file was saved on its crease pattern, so it opens in Edit.
    await page.getByRole('button', { name: /^Fold workspace/ }).click();
    const steps = await page
      .getByText(/^\d+ steps$/)
      .first()
      .textContent({ timeout: 300_000 });
    const count = Number(steps.split(' ')[0]);
    await page.waitForTimeout(4000);
    // To the end of the line the file was left on, a step at a time.
    const last = page.getByText(`Step ${count}`, { exact: true });
    for (let press = 0; press < 2 * count && !(await last.isVisible()); press += 1) {
      await page.keyboard.press(']');
      await page.waitForTimeout(450);
    }
    await last.waitFor();
    await page.waitForTimeout(2500);
    // The tool's instructions, folded away: this picture is of the sequence.
    await page.getByRole('button', { name: /Valley fold · A/ }).click();
    await framePaper(page, await page.getByLabel(/^The folded form/).boundingBox(), paper);
    await settle(page, 1500);
    await saveWindow(page, work, 'fold-page-tree-card', theme);
  } finally {
    await context.close();
  }
}

/** The card's diagram page is this wide: three device pixels to one at the width the page shows it. */
const DIAGRAM_PAGE_WIDTH = 840;

/**
 * The first page of the card's diagram, as the app exports it: the Diagram workspace's own
 * PDF, its first page drawn at the width the folding page needs.
 */
async function captureTreeCardDiagramPage(browser, work, folder) {
  const { context, page } = await openDocument(browser, path.join(folder, 'treecard.osf'));
  try {
    await page.getByRole('button', { name: /^Diagram workspace/ }).click();
    await page.getByRole('button', { name: 'Export…' }).click({ timeout: 300_000 });
    const dialog = page.getByRole('dialog');
    await dialog.getByText(/\d+ pages/).waitFor({ timeout: 300_000 });
    await page.waitForTimeout(1500);
    const download = page.waitForEvent('download', { timeout: 300_000 });
    await dialog.getByRole('button', { name: 'Export PDF' }).click();
    const pdf = path.join(work, 'tree-card.pdf');
    await (await download).saveAs(pdf);
    const drawn = path.join(work, 'tree-card-page');
    execFileSync('pdftoppm', [
      '-f',
      '1',
      '-l',
      '1',
      '-scale-to-x',
      String(DIAGRAM_PAGE_WIDTH),
      '-scale-to-y',
      '-1',
      '-png',
      '-singlefile',
      pdf,
      drawn,
    ]);
    const name = 'tree-card-diagram-page.webp';
    execFileSync('cwebp', [
      '-quiet',
      '-q',
      '84',
      '-m',
      '6',
      '-sharp_yuv',
      `${drawn}.png`,
      '-o',
      path.join(vectorDir, name),
    ]);
    console.log(`  fold-page/${name}`);
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch();
const work = mkdtempSync(path.join(tmpdir(), 'fold-page-figures-'));
mkdirSync(vectorDir, { recursive: true });
try {
  if (!only || only === 'folds') {
    console.log('the swan');
    await captureSwan(browser);
    console.log('named folds');
    await captureNamedFolds(browser);
    await captureCollapse(browser);
    await captureUnfold(browser, work);
  }
  if (!only || only === 'models') {
    if (models && existsSync(path.join(models, 'box.osf'))) {
      console.log('models');
      await capturePairs(browser, models, MODEL_FOLDS);
    } else {
      console.log('models: skipped (pass --models <dir> with box.osf and flapping_fan.osf)');
    }
  }
  if (!only || only === 'windows') {
    for (const theme of ['light', 'dark']) {
      console.log(`windows, ${theme}`);
      await captureWindows(browser, work, theme);
    }
  }
  if (!only || only === 'tree-card') {
    if (models && existsSync(path.join(models, 'treecard.osf'))) {
      console.log('tree card');
      for (const theme of ['light', 'dark']) {
        await captureTreeCardWindow(browser, work, models, theme);
      }
      await captureTreeCardDiagramPage(browser, work, models);
    } else {
      console.log('tree card: skipped (pass --models <dir> with treecard.osf)');
    }
  }
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
console.log('done. Run apps/web/scripts/gen-landing-images.sh for the responsive variants.');
