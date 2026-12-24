import { useCallback, useMemo } from 'react';
import { trackDiagramPageSetupChanged, type DiagramPageSetting } from '../../analytics';
import { reportError } from '../../monitoring';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_PAGE_SETUP,
  defaultHanStyle,
  type DiagramHanStyle,
  type DiagramPageOrientation,
  type DiagramPageSetup,
  type DiagramPaperSize,
  type DiagramStep,
  stepsOf,
} from '../document/diagramDocument';
import { newStepsTakeFoldLines } from '../foldLines/foldLineSwitches';
import { browserFontSource } from '../fonts/browserFontSource';
import { loadDiagramFonts } from '../fonts/diagramFonts';
import { diagramFontTexts, diagramUsesHanStyle } from './diagramPages';
import type { DiagramStyleChoice } from './diagramStyleChoices';
import { fontTextSetter } from './fontTextSetter';
import { pageCapacity, paginate } from './pagePlan';
import { gridLimits, heldToGrid, paperSideEdit, paperSizeEdit, printPaper } from './printPaper';
import {
  stepNumberChoice,
  stepNumberChoicePatch,
  type DiagramStepNumberChoice,
} from './stepNumberDisplay';
import { keptNumberOffsets } from './stepNumberSwitch';

const NO_STEPS: readonly DiagramStep[] = [];

/**
 * Change the page setup, one undo step, and count which setting changed: the
 * Page pane's one way to commit a page setting, whichever section it is in.
 */
export function setPageSetting(patch: Partial<DiagramPageSetup>, setting: DiagramPageSetting) {
  if (useWorkspaceStore.getState().setDiagramPage(patch)) trackDiagramPageSetupChanged(setting);
}

/** The page setup as the store has it now: a diagram not made yet, a new one's. */
function currentPage(): DiagramPageSetup {
  return useWorkspaceStore.getState().diagram?.page ?? DEFAULT_PAGE_SETUP;
}

/**
 * Choose the paper size, Custom starting from the sheet the page has (`paperSizeEdit`), and count which. Each paper
 * edit here brings the grid's columns and rows down to what the new sheet offers (`heldToGrid`).
 */
export function setPaperSize(size: DiagramPaperSize) {
  const page = currentPage();
  if (useWorkspaceStore.getState().setDiagramPage(heldToGrid(page, paperSizeEdit(page, size))))
    trackDiagramPageSetupChanged('size', { paperSize: size });
}

/** Give the custom sheet `mm` across the printed page or down it, the page turned to suit (`paperSideEdit`). */
export function setPaperSide(side: 'width' | 'height', mm: number) {
  const page = currentPage();
  setPageSetting(
    heldToGrid(page, paperSideEdit(page, side, mm)),
    side === 'width' ? 'paper_width' : 'paper_height'
  );
}

/** Turn the page. */
export function setOrientation(orientation: DiagramPageOrientation) {
  setPageSetting(heldToGrid(currentPage(), { orientation }), 'orientation');
}

/**
 * Show the diagram's step numbers as `choice` says (`stepNumberDisplay.ts`),
 * one undo step, and count it: where a number standing apart goes, or before
 * its caption, or hidden. A number a hand moved stays where it is when the
 * flow's rule changes (`stepNumberSwitch.ts`): its spot under each rule is
 * laid out with the diagram's fonts, loaded first; without them it is
 * switched all the same, and a moved number keeps its offset from the new
 * spot. With no diagram yet the store makes one, as it does for every page
 * setting.
 */
export async function setStepNumbers(choice: DiagramStepNumberChoice): Promise<void> {
  const loaded = useWorkspaceStore.getState().diagram;
  const page = loaded?.page ?? DEFAULT_PAGE_SETUP;
  if (stepNumberChoice(page) === choice) return;
  const numbers = stepNumberChoicePatch(choice, page.layout);
  const rule = numbers.stepNumbers;
  const moved =
    loaded !== null &&
    rule !== undefined &&
    rule !== loaded.page.stepNumbers &&
    stepsOf(loaded).some((step) => step.place?.number !== undefined);
  const fonts =
    loaded && moved
      ? await loadDiagramFonts(diagramFontTexts(loaded), loaded.hanStyle, browserFontSource).catch(
          (error: unknown) => {
            reportError(error, { surface: 'diagram:step-numbers' });
            return null;
          }
        )
      : null;
  // The diagram as it is now, the fonts in hand: laid out and committed in one go, so no edit falls between.
  const document = useWorkspaceStore.getState().diagram;
  const offsets =
    fonts && document
      ? keptNumberOffsets(
          document,
          numbers,
          fontTextSetter(
            (key, weight) => fonts.font(key, weight)?.metrics ?? null,
            document.hanStyle
          )
        )
      : new Map<string, [number, number] | null>();
  if (useWorkspaceStore.getState().setDiagramStepNumbers(numbers, offsets)) {
    trackDiagramPageSetupChanged('step_numbers', { stepNumbers: choice });
  }
}

/**
 * The Page pane's store bindings (AGENTS.md › Panel components): the page
 * setup — its paper size, a custom size's sides and its orientation through
 * their own edits (`printPaper.ts`), and the most columns and rows its sheet
 * offers — a flow page's own count of steps, style and Han style (and whether
 * any text the Han style sets is in the diagram), and whether new steps get
 * their fold lines, each change one undo step and one count of which setting
 * changed, and how many pages the steps make.
 *
 * The flow path's colour is not here: its row binds itself
 * (`usePathColorPick`), so that a pick's moves re-render the row alone.
 */
export function useDiagramPageSetup() {
  const page = useWorkspaceStore((state) => state.diagram?.page ?? DEFAULT_PAGE_SETUP);
  const style = useWorkspaceStore((state) => state.diagram?.style ?? DEFAULT_DIAGRAM_STYLE);
  // A diagram not made yet takes the author's language's, as its first edit will.
  const hanStyle = useWorkspaceStore(
    (state) =>
      state.diagram?.hanStyle ??
      defaultHanStyle(typeof document === 'undefined' ? null : document.documentElement.lang)
  );
  // Offered only while a text it sets is in the diagram.
  const usesHanStyle = useWorkspaceStore((state) =>
    state.diagram ? diagramUsesHanStyle(state.diagram) : false
  );
  const foldLines = useWorkspaceStore((state) =>
    state.diagram ? newStepsTakeFoldLines(state.diagram) : true
  );
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const steps = useWorkspaceStore((state) => (state.diagram ? stepsOf(state.diagram) : NO_STEPS));
  // A page without a count of its own holds this many: the grid's readout.
  const perPage = pageCapacity(page);
  // The most columns and rows the sheet offers: the grid's steppers' ends.
  const limits = gridLimits(printPaper(page));
  const pageCount = useMemo(() => paginate(steps, page).length, [steps, page]);

  /** Give flow page `pageIndex` its own count of steps, or with null return it to the default. */
  const setPageSteps = useCallback((pageIndex: number, count: number | null) => {
    if (useWorkspaceStore.getState().setDiagramPageSteps(pageIndex, count)) {
      trackDiagramPageSetupChanged(count === null ? 'page_steps_reset' : 'page_steps');
    }
  }, []);
  const setStyle = useCallback((choice: DiagramStyleChoice) => {
    if (useWorkspaceStore.getState().setDiagramStyle(choice.style)) {
      trackDiagramPageSetupChanged('style', { style: choice.analytics });
    }
  }, []);
  const setHanStyle = useCallback((next: DiagramHanStyle) => {
    if (useWorkspaceStore.getState().setDiagramHanStyle(next))
      trackDiagramPageSetupChanged('han_style');
  }, []);
  const setFoldLines = useCallback((on: boolean) => {
    if (useWorkspaceStore.getState().setDiagramNewStepFoldLines(on))
      trackDiagramPageSetupChanged('fold_lines', { foldLines: on ? 'on' : 'off' });
  }, []);

  return {
    page,
    style,
    hanStyle,
    usesHanStyle,
    foldLines,
    readOnly,
    stepCount: steps.length,
    perPage,
    pageCount,
    gridLimits: limits,
    setPage: setPageSetting,
    setPaperSize,
    setPaperSide,
    setOrientation,
    setStepNumbers,
    setPageSteps,
    setStyle,
    setHanStyle,
    setFoldLines,
  };
}
