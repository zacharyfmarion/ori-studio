import { usePlacementReflowNotice } from '../../diagram/pages/usePlacementReflowNotice';
import { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { trackDiagramViewSwitched } from '../../analytics';
import { handleMenuAction } from '../../commands/menuActions';
import {
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_PAGE_SETUP,
  stepsOf,
  type DiagramAsset,
  type DiagramEntry,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { stepPageFits } from '../../diagram/pages/pageOverflow';
import { useDiagramPages } from '../../diagram/pages/useDiagramPages';
import {
  fillStepFromReferences,
  openReferencesBrowser,
} from '../../diagram/references/referencesBrowserActions';
import { openDiagramStep } from '../../diagram/openDiagramStep';
import { drawPattern, editStepPattern } from '../../diagram/pattern/patternEditorActions';
import { stepCard } from '../../diagram/stepCard';
import { hasFoldSteps, openFoldBrowser } from '../../diagram/fold/foldBrowserActions';
import {
  DIAGRAM_PAGE_PANE_ID,
  revealDiagramPane,
  useDiagramPaneReveal,
} from '../../diagram/useDiagramPaneReveal';
import { refreshAllDiagramSteps } from '../../diagram/capture/captureQueue';
import { openDiagramPatternPicker } from '../../diagram/capture/stepCaptureActions';
import { stopStepsRun } from '../../diagram/capture/stepsRun';
import { useDiagramCardLinks } from '../../diagram/capture/useCardLinks';
import { useDiagramLinkedPose } from '../../diagram/capture/useDiagramLinkedPose';
import { useEditPatternOpen } from '../../diagram/capture/useEditPattern';
import { pickStepPictures } from '../../diagram/upload/addStepPictures';
import { useStepPictureDrop } from '../../diagram/upload/useStepPictureDrop';
import { importInto, importIntoStep } from '../../diagram/import/stepImportActions';
import {
  addDiagramStep,
  appendDiagramStep,
  insertDiagramStepBeside,
  insertDiagramTurn,
  makeDiagramStepTurn,
  useAddDiagramStep,
  useDiagramPoseActions,
} from '../../diagram/useDiagramActions';
import { useDiagramShortcuts } from '../../diagram/useDiagramShortcuts';
import { useDiagramStepMenu } from '../../diagram/useDiagramStepMenu';
import { useDiagramPrintUiStore } from '../../store/diagramPrintUiStore';
import { useLayoutStore } from '../../store/layoutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { DiagramViewMode } from '../../store/workspaceStore/types';
import { DiagramEmptyState } from '../diagram/DiagramEmptyState';
import { DiagramHeader } from '../diagram/DiagramHeader';
import { DiagramPageOverflowNotice } from '../diagram/DiagramPageOverflowNotice';
import { DiagramPagesView } from '../diagram/DiagramPagesView';
import { useReferencesStepWays } from '../../diagram/references/useReferencesStepWays';
import { usePublishPrintedFrames } from '../../diagram/pages/printedFrames';
import { DiagramStepDetail } from '../diagram/DiagramStepDetail';
import { DiagramStepsGrid } from '../diagram/DiagramStepsGrid';
import { ContextMenu } from '../ui/ContextMenu';
import { Notice } from '../ui/Notice';
import styles from './DiagramPanel.module.css';

const NO_STEPS: readonly DiagramStep[] = [];
const NO_ENTRIES: readonly DiagramEntry[] = [];
const NO_ASSETS: Readonly<Record<string, DiagramAsset>> = {};

const openOnDoubleClick = (stepId: string) => void openDiagramStep(stepId, 'double_click');
const openFromCard = (stepId: string, mode: 'pose' | 'annotate') =>
  void openDiagramStep(stepId, 'card', mode);
/** With no crease pattern open, the way to one: Edit, to open or draw it (D12). */
const goToEdit = () => void handleMenuAction('view.edit');

// Straight from the click, so the browser opens its picker (a user gesture).
const uploadPictures = () => void pickStepPictures();
const uploadPictureFor = (stepId: string) => void pickStepPictures({ replaceStepId: stepId });
/** Link pattern… from the header or the empty diagram: a new step, and its pattern picker. */
const refreshAll = () => void refreshAllDiagramSteps();
const drawNewPattern = () => void drawPattern();
/** A card's buttons take no focus, so it goes back to the card. */
const drawOnCard = (stepId: string) => void drawPattern(stepId, stepCard(stepId));
const editOnCard = (stepId: string) => void editStepPattern(stepId, stepCard(stepId));
const appendStep = () => void appendDiagramStep();
const insertBefore = (stepId: string) => void insertDiagramStepBeside(stepId, 'before');
const addTurn = (kind: 'turn-over' | 'rotate') => void insertDiagramTurn(kind, 'add_menu');
const makeTurn = (stepId: string, kind: 'turn-over' | 'rotate') =>
  void makeDiagramStepTurn(stepId, kind);
/** A card's own Delete (D24): as the menu's, asking first for a step with work in it. */
const deleteFromCard = (id: string) =>
  void useWorkspaceStore.getState().confirmDeleteDiagramSteps([id]);
const linkNewStep = () => {
  const stepId = addDiagramStep();
  if (stepId) openDiagramPatternPicker(stepId);
};

const switchView = (view: DiagramViewMode) => {
  const store = useWorkspaceStore.getState();
  if (store.diagramView === view) return;
  store.setDiagramView(view);
  trackDiagramViewSwitched(view);
};

/** A press on a page outside its steps: a question about the page. */
const revealPagePane = () => revealDiagramPane(DIAGRAM_PAGE_PANE_ID);

/**
 * The Diagram workspace: the steps of a folding sequence in order, each a
 * picture and an instruction, on their way to printed pages.
 *
 * A composition site (AGENTS.md › Panel components): the header, the grid and
 * the empty state are children, the verbs live in `diagram/actions/`, and the
 * store bindings in `diagram/useDiagramActions.ts`, the keys in
 * `useDiagramShortcuts`, the card menu in `useDiagramStepMenu` and dropped
 * pictures in `useStepPictureDrop`. No keyboard handling here.
 * The selected step's controls are the Step pane beside this one
 * (`DiagramStepPanel`), which reads the store on its own.
 *
 * Nothing here creates a diagram: the first edit does (`commit` in the slice),
 * so opening the workspace on a project without one leaves it without one.
 */
export function DiagramPanel() {
  const { t } = useTranslation();
  const setViewDrawerSlot = useLayoutStore((state) => state.setViewDrawerSlot);
  // The order — steps and the turns between them (D22) — and the steps alone,
  // which are numbered, opened, laid out and exported.
  const entries = useWorkspaceStore((state) => state.diagram?.steps ?? NO_ENTRIES);
  const steps = useWorkspaceStore((state) => (state.diagram ? stepsOf(state.diagram) : NO_STEPS));
  const assets = useWorkspaceStore((state) => state.diagram?.assets ?? NO_ASSETS);
  const style = useWorkspaceStore((state) => state.diagram?.style ?? DEFAULT_DIAGRAM_STYLE);
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const printing = useDiagramPrintUiStore((state) => state.preparing);
  const selectedStepId = useWorkspaceStore((state) => state.diagramSelectedStepId);
  const selectedStepIds = useWorkspaceStore((state) => state.diagramSelectedStepIds);
  const selectStep = useWorkspaceStore((state) => state.selectDiagramStep);
  const pressListEntry = useWorkspaceStore((state) => state.pressDiagramStep);
  const clearSelection = useWorkspaceStore((state) => state.clearDiagramSelection);
  const detail = useWorkspaceStore((state) => state.diagramDetail);
  const closeStep = useWorkspaceStore((state) => state.closeDiagramStep);
  const openStepIn = useWorkspaceStore((state) => state.openDiagramStep);
  const setAnnotateTool = useWorkspaceStore((state) => state.setDiagramAnnotateTool);
  const poseActions = useDiagramPoseActions(detail !== null ? selectedStepId : null);
  const addStep = useAddDiagramStep();
  const rootRef = useRef<HTMLElement | null>(null);
  const menu = useDiagramStepMenu(rootRef);
  const keys = useDiagramShortcuts({ openStepMenu: menu.openStepMenu });
  const { dropTarget, ...dropHandlers } = useStepPictureDrop();
  const links = useDiagramCardLinks(steps, style);
  const patternOpen = useEditPatternOpen();
  const foldSteps = useWorkspaceStore(hasFoldSteps);
  const stepsRun = useWorkspaceStore((state) => state.diagramStepsRun);
  const diagram = useWorkspaceStore((state) => state.diagram);
  const view = useWorkspaceStore((state) => state.diagramView);
  useDiagramPaneReveal();
  // Laid out in either view: the pages are the Pages view, and the cards say
  // whose text the pages cut.
  // A diagram of turns alone lays out too: an empty page, its turns having no steps to stand between.
  const pages = useDiagramPages(entries.length > 0 ? diagram : null);
  const page = diagram?.page ?? DEFAULT_PAGE_SETUP;
  const pageFits = useMemo(() => stepPageFits(pages.pages?.layout), [pages.pages]);
  // And the size each step prints at, for the Layers pane's warnings (Revision 2).
  usePublishPrintedFrames(pages.pages, pages.of);
  usePlacementReflowNotice();

  const detailIndex =
    detail !== null && selectedStepId !== null
      ? steps.findIndex((step) => step.id === selectedStepId)
      : -1;
  // Held for as long as the detail is open on a linked step: its fold, between
  // verbs. With no detail open, the step selected in the Pages view, whose
  // pose the Layers pane offers there too (Zach, 2026-10-19) — folded only
  // when a verb asks, never for a live view it does not have.
  const inspected =
    detailIndex < 0 && view === 'pages'
      ? (steps.find((step) => step.id === selectedStepId) ?? null)
      : null;
  const linkedPose = useDiagramLinkedPose(detailIndex >= 0 ? steps[detailIndex] : inspected, {
    live: detailIndex >= 0,
  });
  // A References step's other ways to fold its card, while its detail is open (D23).
  const ways = useReferencesStepWays(detailIndex >= 0 ? steps[detailIndex]! : null);
  if (detailIndex >= 0) {
    const step = steps[detailIndex];
    return (
      <section
        ref={rootRef}
        className="panel-shell"
        aria-label={t('panels:diagram.label', 'Diagram')}
        onPointerDownCapture={keys.onPointerDownCapture}
        {...dropHandlers}
      >
        <DiagramStepDetail
          // A new detail per step: it takes focus as it opens, and keeps none of the last.
          key={step.id}
          step={step}
          assets={assets}
          style={style}
          number={detailIndex + 1}
          count={steps.length}
          readOnly={readOnly}
          mode={detail ?? 'pose'}
          onMode={(mode) => openStepIn(step.id, mode)}
          onAnnotateTool={setAnnotateTool}
          poseActions={poseActions}
          linkedPose={linkedPose}
          ways={ways}
          onBack={closeStep}
          onStep={(direction) => {
            const next = steps[detailIndex + direction];
            if (next) selectStep(next.id);
          }}
          onUpload={() => uploadPictureFor(step.id)}
          onDraw={() => void drawPattern(step.id)}
          patternOpen={patternOpen}
          onLink={() => openDiagramPatternPicker(step.id)}
          onFromReferences={() => fillStepFromReferences(step.id)}
          onGoToEdit={goToEdit}
          dropping={dropTarget !== null}
          drawerSlot={setViewDrawerSlot}
        />
      </section>
    );
  }

  return (
    <section
      ref={rootRef}
      className="panel-shell"
      aria-label={t('panels:diagram.label', 'Diagram')}
      onPointerDownCapture={keys.onPointerDownCapture}
      {...dropHandlers}
    >
      <DiagramHeader
        stepCount={steps.length}
        view={view}
        onViewChange={switchView}
        readOnly={readOnly}
        onAddStep={addStep}
        onImport={() => void handleMenuAction('file.importDiagramSteps')}
        onUpload={uploadPictures}
        patternOpen={patternOpen}
        onLink={linkNewStep}
        onDrawPattern={drawNewPattern}
        onFromReferences={openReferencesBrowser}
        foldSteps={foldSteps}
        onFromFold={openFoldBrowser}
        onAddTurn={addTurn}
        staleCount={links.refreshable}
        poseAgainCount={links.poseAgain}
        stepsRun={stepsRun}
        onRefreshAll={refreshAll}
        onStopRun={stopStepsRun}
        onExport={() => void handleMenuAction('file.exportDiagram')}
        onExportVideo={() => void handleMenuAction('file.exportDiagramVideo')}
        onPrint={() => void handleMenuAction('file.printDiagram')}
        printing={printing}
        drawerSlot={setViewDrawerSlot}
      />
      {readOnly && (
        <div className={styles.notice}>
          <Notice>
            {t(
              'panels:diagram.readOnlyNotice',
              'This diagram was made with a newer Ori Studio, so it opens read-only here. Saving keeps it exactly as it came.'
            )}
          </Notice>
        </div>
      )}
      {view === 'pages' && steps.length > 0 && (
        <DiagramPageOverflowNotice pages={pages.pages} className={styles.notice} />
      )}
      <div
        className="panel-body"
        onContextMenu={entries.length > 0 ? menu.onContextMenu : undefined}
      >
        {entries.length > 0 && view === 'pages' ? (
          <DiagramPagesView
            pages={pages.pages}
            failed={pages.failed}
            steps={steps}
            selectedStepId={selectedStepId}
            pathColor={page.pathColor}
            // The Pages view frames again on another sheet itself, once its pages are laid out on it.
            fitKey={diagram?.id ?? ''}
            onSelect={selectStep}
            onPageClick={revealPagePane}
          />
        ) : entries.length === 0 ? (
          <DiagramEmptyState
            readOnly={readOnly}
            dropTarget={dropTarget !== null}
            onAddStep={addStep}
            onDraw={drawNewPattern}
            onImport={importInto}
            patternOpen={patternOpen}
            foldSteps={foldSteps}
            onLink={linkNewStep}
            onGoToEdit={goToEdit}
          />
        ) : (
          <DiagramStepsGrid
            entries={entries}
            assets={assets}
            style={style}
            selectedStepId={selectedStepId}
            selectedStepIds={selectedStepIds}
            dropTarget={dropTarget}
            readOnly={readOnly}
            onPress={pressListEntry}
            onClear={clearSelection}
            onMenu={menu.openStepMenuAt}
            onOpen={openOnDoubleClick}
            onUpload={uploadPictureFor}
            onDraw={drawOnCard}
            onEditPattern={editOnCard}
            links={links}
            pageFits={pageFits}
            patternOpen={patternOpen}
            foldSteps={foldSteps}
            onLink={openDiagramPatternPicker}
            onImport={importIntoStep}
            onOpenIn={openFromCard}
            onGoToEdit={goToEdit}
            onAppend={readOnly ? undefined : appendStep}
            onInsertBefore={readOnly ? undefined : insertBefore}
            onMakeTurn={makeTurn}
            onDelete={deleteFromCard}
          />
        )}
      </div>
      <ContextMenu
        open={menu.controller.open}
        x={menu.controller.x}
        y={menu.controller.y}
        items={menu.controller.items}
        onOpenChange={menu.controller.onOpenChange}
        onCloseAutoFocus={menu.controller.onCloseAutoFocus}
      />
    </section>
  );
}
