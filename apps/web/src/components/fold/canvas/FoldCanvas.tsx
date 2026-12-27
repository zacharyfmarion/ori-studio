import { ViewportStatusReadout } from '../../ui/ViewportStatusReadout';
import { useFoldReveal } from '../../../fold/canvas/useFoldReveal';
import { useFoldOrderInspection } from '../../../fold/orders/useFoldOrderInspection';
import { useFoldCreaseCollapseConstraints } from '../../../fold/creaseCollapse/useFoldCreaseCollapseConstraints';
import { foldRegionTint } from '../../../fold/canvas/foldPaneOverlays';
import { useFoldImportOrderUi } from '../../../fold/orders/foldImportOrderUi';
import { foldOrderChoiceKey } from '../../../fold/io/foldImportFlow';
import { FoldImportOrderChooser } from '../orders/FoldImportOrderChooser';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CpSurfaceControls } from '../../../cp-workspace/surface/useCpSurface';
import { ToolOptionLayer } from '../../../cp-workspace/toolOptions/ToolOptionLayer';
import type { CpToolOptionWindow } from '../../../cp-workspace/toolOptions/toolOptionWindow';
import { altModifierLabel, primaryModifierLabel } from '../../../lib/platform';
import { useFoldPaperStyle } from '../../../fold/sequence/useFoldPaperStyle';
import { useIsCoarsePointerSurface } from '../../../platform/pointerSurface';
import { useIsPhoneLayout } from '../../../platform/phoneLayout';
import { useSettingsStore } from '../../../store/settingsStore';
import { useThemeStore } from '../../../store/themeStore';
import { useFoldSession } from '../../../fold/session/useFoldSession';
import { foldTools, useFoldTools } from '../../../fold/tools/foldToolState';
import { foldToolWindow } from '../../../fold/tools/foldToolWindow';
import { useFoldShortcutLabels } from '../../../fold/tools/useFoldShortcutLabels';
import {
  foldToolKindControl,
  registerFoldCanvasVerbs,
} from '../../../fold/canvas/foldCanvasCommands';
import { registerFoldKindControl } from '../../../fold/sequence/foldCommands';
import {
  chooserBounds,
  chooserKeys,
  foldAlongOverlay,
  foldCanvasHover,
  foldChoiceNote,
  foldCrimpWindowView,
  foldFreeLineStart,
  foldLocatedLines,
  foldReverseWindowView,
  foldShownPicks,
  foldSinkWindowView,
  foldTuckWindowView,
  foldVertexWindowView,
  foldWindowPreview,
  takenLinesPending,
} from '../../../fold/canvas/foldCanvasModel';
import { useFoldFanMarks } from '../../../fold/canvas/vertex/useFoldFanMarks';
import { useFoldPetalMarks } from '../../../fold/canvas/vertex/useFoldPetalMarks';
import { useFoldSquashMarks } from '../../../fold/canvas/vertex/useFoldSquashMarks';
import { useFoldSwivelMarks } from '../../../fold/canvas/vertex/useFoldSwivelMarks';
import { useFoldVertexGuides } from '../../../fold/canvas/vertex/useFoldVertexGuides';
import { swivelMeetingMarks } from '../../../fold/canvas/vertex/swivelMeeting';
import {
  foldHoverEcho,
  foldHoverRetaken,
  foldPaneOverlay,
  joinFills,
} from '../../../fold/canvas/foldPaneOverlays';
import { setFoldPaneDisplay, useFoldPaneDisplay } from '../../../fold/canvas/foldPaneDisplay';
import type { FoldHit, FoldPaneId, FoldPick } from '../../../fold/canvas/foldPicking';
import { useFoldPhonePane } from '../../../fold/canvas/foldPhonePane';
import { useFoldCanvasInks } from '../../../fold/canvas/useFoldCanvasInks';
import {
  foldedPreviewScene,
  restingSpread,
  useFoldCanvasPaint,
} from '../../../fold/canvas/useFoldCanvasPaint';
import { useFoldCreasePatternStrokes } from '../../../fold/canvas/useFoldCreasePatternStrokes';
import {
  foldCanvasChoice,
  marksMadeAt,
  useFoldCanvasVerbs,
} from '../../../fold/canvas/useFoldCanvasVerbs';
import { useFoldPlacedToolDrop } from '../../../fold/canvas/useFoldPlacedToolDrop';
import { useFoldCanvasShortcuts } from '../../../fold/canvas/useFoldCanvasShortcuts';
import { useFoldReadOnly } from '../../../fold/canvas/useFoldRailGroups';
import { useFoldPaneSpread } from '../../../fold/canvas/useFoldPaneSpread';
import { useFoldStateView } from '../../../fold/canvas/useFoldStateView';
import { useFoldToolPreview } from '../../../fold/canvas/useFoldToolPreview';
import { foldShownPreview, foldWindowShown } from '../../../fold/canvas/foldHeldPreview';
import { useFoldPreviewArrows } from '../../../fold/canvas/useFoldPreviewArrows';
import { useFoldStepLetters } from '../../../fold/canvas/useFoldStepLetters';
import { useFoldWindowInset } from '../../../fold/canvas/useFoldWindowInset';
import { useFoldWovenInterval } from '../../../fold/canvas/useFoldWovenInterval';
import { useFoldRepeatCreases } from '../../../fold/repeat/useFoldRepeatCreases';
import { useFoldRepeatMarks } from '../../../fold/repeat/useFoldRepeatMarks';
import { useFoldCreaseCollapseMarks } from '../../../fold/creaseCollapse/useFoldCreaseCollapseMarks';
import { foldInsertWindow } from '../../../fold/insert/foldInsertWindow';
import { useFoldInsert } from '../../../fold/insert/useFoldInsert';
import { isSequenceTool } from '../../../fold/tools/foldToolCatalog';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { shownFoldSequence } from '../../../store/workspaceStore/foldState';
import { FoldToolWindow } from '../FoldToolWindow';
import { FoldActionLayer } from './FoldActionLayer';
import { FoldCreaseAngleBadges } from './FoldCreaseAngleBadges';
import { FoldPane } from './FoldPane';
import { useFoldPhoneBarGroups } from './useFoldPhoneBarGroups';
import { FoldViewportToolbar } from './FoldViewportToolbar';
import {
  useFoldStepSpread,
  useFoldStepSpreadShown,
} from '../../../fold/sequence/useFoldStepSpread';
import { useFoldPlacedPane } from '../../../fold/canvas/placed/useFoldPlacedPane';
import { foldPlacedSpreadAmount } from '../../../fold/canvas/placed/foldPlacedSpread';
import { useFoldPlacedTools } from '../../../fold/canvas/placed/useFoldPlacedTools';
import { useFoldPlacedOverlays } from '../../../fold/canvas/placed/useFoldPlacedOverlays';
import { useFoldPosedPreview } from '../../../fold/canvas/placed/useFoldPosedPreview';
import { useFoldPlacedArrow } from '../../../fold/canvas/placed/useFoldPlacedArrow';
import { useFoldCameraSequence } from '../../../fold/canvas/placed/foldCameraSequence';
import { foldViewActions } from '../../../fold/canvas/placed/foldViewVerbs';
import { SimulatorViewCube } from '../../../paper3d/orbit/viewCube/SimulatorViewCube';
import { FoldViewCubeCorner } from './FoldViewCubeCorner';
import styles from './FoldCanvas.module.css';

/** No feedback over a pane: an order being chosen, or the model turning under a drag. */
const NO_PANE_OVERLAY = { points: null, strokes: null };

/**
 * The Fold workspace's canvas (plan D11, D13, D14): the folded form on the
 * left, painted through the shared paper painter in the user's paper style,
 * and its crease pattern on the right, drawn as Edit's canvas draws one
 * (`useFoldCreasePatternStrokes`) — each a `FoldPane`, Fold's `PaperPane`;
 * the tool window over the viewport's corner; the viewport
 * toolbar along the bottom. Moving to another step shows it, with no
 * transition. The tool rail
 * is the panel's, down its whole side (`FoldWorkspaceRail`). A crease pattern
 * dropped on it is the panel's to import (`useFoldDrop`, in `FoldPanel`). On
 * a phone, one pane at a time: the starred tools and the pane switch on the
 * bar (`useFoldPhoneBarGroups`), the rest in the header's sheet; the tool window
 * starts as its title bar, so the paper stays in view while points are
 * picked (`FoldToolWindow`).
 *
 * A composition site: what the tools do is `fold/tools` (the state, the
 * registry, the step builder) and `fold/canvas` (picking, the pipeline to the
 * session, the verbs, the keys); this mounts them and hands each surface its
 * part. `sendToEdit` is the toolbar's slot for that verb, which the panel
 * supplies.
 */
export function FoldCanvas({ sendToEdit }: { sendToEdit?: ReactNode }) {
  const { t } = useTranslation();
  // The composition site holds the engine: while the canvas is up, the worker runs and the sequence replays.
  const session = useFoldSession();
  const view = useFoldStateView();
  const tools = foldTools();
  const toolState = useFoldTools((state) => state);
  // A 3D state's picks, at the frame its camera settled on: the tools read the
  // plane the first pick fixed, as a flat state's tools read the state.
  const placedTools = useFoldPlacedTools({ session, view, toolState });
  const { toolView, picks: placedPicks } = placedTools;
  // While a new seed's step is on its way, the last answer stays on show: nothing goes and comes back under a click.
  const preview = foldShownPreview(useFoldToolPreview(session, toolView, toolState));
  // The folded form's layers spread as the step on screen says, its switch on
  // the bar — on a flat state at rest: flat once a tool picks, or locates a
  // fold, and while a sequence tool shows another state than the step's (a 3D
  // state keeps its spread, `placedSpread`). Spread, the paper is picked,
  // hovered and lettered where it is drawn.
  const picking =
    toolState.picks.length > 0 || isSequenceTool(toolState.tool) || toolState.tool === 'collapse';
  const stepSpread = useFoldStepSpreadShown(view.cursorId);
  const importChoice = useFoldImportOrderUi((s) => s.choosing);
  const importPreview = importChoice?.previews.get(foldOrderChoiceKey(importChoice.choice));
  const resolvingOrder = !!importChoice || preview.orderResolution?.active === true;
  const orderScene = importChoice
    ? importPreview?.status === 'ready'
      ? importPreview.scene
      : (importChoice.displayed ?? null)
    : resolvingOrder
      ? (preview.landed?.scene ?? null)
      : null;
  const inspection = useFoldOrderInspection(
    importChoice
      ? `import:${importChoice.opened.import}`
      : resolvingOrder
        ? (preview.orderResolution?.key ?? null)
        : null,
    orderScene
  );
  const importSpread = useFoldImportOrderUi((s) => s.spread);
  // Adjust spread's drag is unavailable on a 3D state, where a plain drag turns the model (plan §2, D9, D17).
  const reveal = useFoldReveal(
    view.cursorId,
    stepSpread,
    !picking &&
      !resolvingOrder &&
      preview.action === null &&
      preview.analysis === null &&
      view.placed !== true
  );
  const shownSpread =
    importChoice && view.cursorId === null
      ? importSpread
      : resolvingOrder
        ? stepSpread
        : restingSpread(reveal.shown, preview, picking);
  const paneSpread = useFoldPaneSpread(
    view,
    shownSpread,
    shownSpread ? foldedPreviewScene(preview, orderScene) : null
  );
  const { verbs, queued, committing } = useFoldCanvasVerbs(
    session,
    tools,
    toolView,
    preview,
    paneSpread.index,
    placedTools.picking
  );
  // A tool that needs flat paper goes down once a 3D state lands on screen (D6), without a word
  // when the state is its own step being committed.
  useFoldPlacedToolDrop(tools, committing);
  useEffect(() => registerFoldCanvasVerbs(verbs), [verbs]);
  // Edit layer order… in Collapse's window and its review: the Layer order dialog on the order on screen.
  const constrain = useFoldCreaseCollapseConstraints(
    session,
    preview.creaseCollapse ?? null,
    verbs.acceptCollapseOrder
  );
  // The menus' and the step cards' Valley / Mountain / Precrease arm the tools' fold.
  useEffect(() => registerFoldKindControl(foldToolKindControl(tools)), [tools]);

  const phone = useIsPhoneLayout();
  const phoneGroups = useFoldPhoneBarGroups(phone);
  const coarse = useIsCoarsePointerSurface();
  const phonePane = useFoldPhonePane();
  const readOnly = useFoldReadOnly();
  // The sequence's own paper style (its Paper tab's), the Diagram style by default.
  const style = useFoldPaperStyle();
  const wheelGesture = useSettingsStore((state) => state.cpWheelGesture);
  const snapRadius = useSettingsStore((state) => state.cpSnapRadius);
  const { keyLabel } = useFoldShortcutLabels();
  const theme = useThemeStore((state) => state.currentTheme);
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const [toolWindowFrame, setToolWindowFrame] = useState<HTMLElement | null>(null);
  // A phone's tool window spans the pane: the paper is fitted above it.
  const inset = useFoldWindowInset(viewport, toolWindowFrame, phone);
  const inks = useFoldCanvasInks(viewport, theme.name);
  // Shared with the step strip, whose cards are the folded pane's pictures.
  const display = useFoldPaneDisplay();
  const [zoomPercent, setZoomPercent] = useState(100);

  // --- The camera verbs of both panes: the toolbar and the zoom keys drive them together.
  const folded = useRef<CpSurfaceControls | null>(null);
  const creases = useRef<CpSurfaceControls | null>(null);
  const eachPane = useCallback((run: (controls: CpSurfaceControls) => void) => {
    for (const controls of [folded.current, creases.current]) if (controls) run(controls);
  }, []);
  const zoomIn = useCallback(() => eachPane((controls) => controls.zoomIn()), [eachPane]);
  const zoomOut = useCallback(() => eachPane((controls) => controls.zoomOut()), [eachPane]);
  const fit = useCallback(() => eachPane((controls) => controls.fit()), [eachPane]);
  const setZoom = useCallback(
    (percent: number) => eachPane((controls) => controls.setZoomPercent(percent)),
    [eachPane]
  );
  const camera = useMemo(
    () => ({ zoomIn, zoomOut, fit, actualSize: () => setZoom(100), setZoomPercent: setZoom }),
    [zoomIn, zoomOut, fit, setZoom]
  );
  useFoldCanvasShortcuts(camera);

  // --- What each pane paints, and frames: the camera fits on a new sequence or sheet; on a new step it
  // keeps the view it had while the step still shows there, and fits again where the step would
  // arrive off screen — a view the user panned, zoomed or turned included (`useCpSurface`).
  const summary = view.summary;
  const spread = useFoldStepSpread(view.cursorId, 'canvas_bar');
  // A rabbit ear's given creases, and the regions its paper that stays is picked among, from its clicks;
  // a petal fold's hinge, and the flaps below it the pointer finds.
  const fanMarks = useFoldFanMarks(view.index, toolState);
  const petalMarks = useFoldPetalMarks(session, view.index, toolState);
  // A swivel's edges that can swing, then the lines its edge lands on, and the swivel under the pointer.
  const swivelMarks = useFoldSwivelMarks(
    view.index,
    toolState,
    preview.vertex?.reach ?? null,
    inks
  );
  // Repeat's preview: the creases it adds, where its folded result puts them.
  const repeatCreases = useFoldRepeatCreases(toolState.tool === 'repeat' ? preview.landed : null);
  // A swivel by its valley and mountain's lines in their pens, until its fold draws its own; a squash's drawn hinge.
  const takenLines = useMemo(
    () => takenLinesPending(view.index, toolState, preview.locatedLine ?? null),
    [view.index, toolState, preview.locatedLine]
  );
  // A squash's flap under the pointer, before it is clicked.
  const squashMarks = useFoldSquashMarks(session, view.index, toolState, placedTools.picking);
  // Collapse's creases set on both panes, and a point they do not fold at.
  const collapseMarks = useFoldCreaseCollapseMarks(preview.creaseCollapse, view.scene, inks);
  const pending =
    collapseMarks.pending ??
    fanMarks?.pending ??
    petalMarks.pending ??
    swivelMarks.pending ??
    takenLines ??
    repeatCreases;
  const regions =
    collapseMarks.regions ?? fanMarks?.regions ?? petalMarks.regions ?? squashMarks.regions;
  // What the Layers section lights: the flap under the pointer, or what a precrease's pick there creases, and its folded edges.
  const sheetScale = view.scene?.sheet ?? null;
  const layersHover = useMemo(
    () => foldCanvasHover(toolState, preview, sheetScale),
    [toolState, preview, sheetScale]
  );
  const paint = useFoldCanvasPaint(
    toolView,
    preview,
    display,
    layersHover.faces,
    inks,
    shownSpread,
    pending,
    orderScene,
    paneSpread.connected ?? undefined,
    shownSpread?.kind === 'connected'
  );
  // On a 3D state, the moving set's tint on the model itself, the other planes dimmed, the located line on the paper as drawn, the crease pattern's hover echoed.
  // Its Layers section picks flaps, as every 3D precrease's does (`picksLayers`): the flap under the pointer is lit.
  // Collapse's Hold still pin lights the paper it picks among on the model too.
  const placedOverlays = useFoldPlacedOverlays({
    placed: view.placed === true,
    scene: view.placedScene ?? null,
    picks: placedPicks,
    preview,
    squashWalls: squashMarks.placedWalls,
    hoveredFlap: toolState.hoveredFlap,
    regions: collapseMarks.placedRegions,
    inks,
  });
  const componentPairs = importChoice?.opened.components[importChoice.component]?.pairs ?? [];
  const orderTint =
    inks && resolvingOrder && !shownSpread
      ? foldRegionTint(
          {
            polygons: [
              inspection.rows
                .filter((row) =>
                  inspection.selected === null
                    ? row.changed ||
                      componentPairs.some(
                        ([a, b]) =>
                          row.faces_top_to_bottom.includes(a) && row.faces_top_to_bottom.includes(b)
                      )
                    : row.index === inspection.selected
                )
                .map((row) => row.polygon),
            ],
            picked: 0,
            at: () => null,
          },
          null,
          inks.accent
        )
      : null;
  // On a 3D state the tool's tint is on the model (`placedOverlays.faceFills`), not over it.
  const foldedTint = resolvingOrder
    ? orderTint
    : view.placed
      ? null
      : joinFills(paint.folded.tint, swivelMarks.tint);
  // The crease pattern as Edit's canvas draws one, not as paper.
  const cpStrokes = useFoldCreasePatternStrokes(paint.creasePattern.lines, viewport, theme.name);
  const sequenceId = useWorkspaceStore((state) => shownFoldSequence(state)?.document.id ?? 'blank');
  const sheetKey = summary ? summary.sheet.map(([x, y]) => `${x},${y}`).join(';') : 'none';
  const framingKey = `${sequenceId}:${sheetKey}`;
  // A valley or mountain short of flat shows its result in the folded pane, held while the next angle is asked
  // and re-posed under a drag; the tools still pick on the state on screen ("Setting the angle", Live preview).
  const posed = useFoldPosedPreview({ view, session, tools: toolState, preview });
  // A 3D state: the 3D paper core draws it, the orbit turns it, and the switch to and from 2D tweens (plan §2);
  // its layers spread as the step's spread says, through the core's spatial spread (D17).
  // The camera's sequence: a fresh sheet's first step brings a sequence into being, and the orbit is kept across it.
  const cameraSequence = useFoldCameraSequence();
  // The 3D viewport keeps the step's spread while a tool picks and previews, as the strip's card draws it: what the
  // tools draw on it is placed on the paper as drawn. A posed result re-posed under a drag rests until the engine
  // answers, and a sequence tool's other state rests, as on the flat pane.
  const showsAnother = isSequenceTool(toolState.tool) || toolState.tool === 'collapse';
  const placedSpread =
    importChoice || resolvingOrder
      ? shownSpread
      : posed.anchor || showsAnother
        ? null
        : reveal.shown;
  const placed = useFoldPlacedPane({
    view: posed.view,
    sequenceId: cameraSequence,
    style,
    flatScene: paint.folded.scene,
    phone,
    spread: foldPlacedSpreadAmount(placedSpread),
    // A posed result is not the state the tools pick on: they keep the frame they settled on, and its faces no fills.
    faceFills: posed.posed ? null : placedOverlays.faceFills,
    ...(posed.posed ? {} : { onSettled: placedTools.onSettled }),
  });
  const viewActions = useMemo(
    () => (placed.verbs ? foldViewActions(t, placed.verbs) : []),
    [placed.verbs, t]
  );
  // On a 3D picture — a 3D state, or a posed result — the fold's arrow is drawn on the plane it happens in.
  const placedArrow = useFoldPlacedArrow({
    placed: posed.view.placed === true,
    posed,
    action: resolvingOrder ? null : preview.action,
    index: toolView.index,
    settled: placed.settled,
    seen: toolState.picks[0]?.placed?.seen ?? null,
  });
  // On a flat one, the arrows a diagram draws for the step.
  const arrows = useFoldPreviewArrows(
    resolvingOrder || posed.view.placed ? null : (preview.arrowStep ?? null)
  );

  // --- The tool's feedback on each pane: a crimp's first line while its
  // second is located; a vertex fold's vertex and choices on the folded one
  // (its creases are paper, `useFoldCanvasPaint`).
  const freeFrom = foldFreeLineStart(toolState);
  const crimpLines = preview.crimp?.lines ?? preview.pleatLines ?? null;
  const located = useMemo(
    () => foldLocatedLines(toolState.tool, preview.action !== null, crimpLines),
    [toolState.tool, preview.action, crimpLines]
  );
  const vertexGuides = useFoldVertexGuides(
    toolView.index,
    preview.vertex,
    toolState.compound.squashTarget,
    inks?.overlay ?? null,
    toolView.placedMap ?? null
  );
  // Repeat's axes on both panes, the one under the pointer previewed, and a line drawn that is none. On a 3D
  // picture, on its paper through the settled frame's map, a drawn line on the plane its first pick fixed.
  const repeatMarks = useFoldRepeatMarks(
    toolView.index,
    view.summary?.sheet ?? null,
    preview.repeat,
    inks?.overlay ?? null,
    toolView.placedMap ?? null
  );
  const drawnMarks = repeatMarks.overlay;
  // Where a swivel's valley meets a folded edge, while its mountain is located from there.
  const meetingMarks = useMemo(
    () => swivelMeetingMarks(paneSpread.index, toolState, inks?.overlay ?? null),
    [paneSpread.index, toolState, inks]
  );
  const vertexMarks =
    collapseMarks.folded ??
    drawnMarks?.folded ??
    vertexGuides.marks ??
    swivelMarks.marks ??
    meetingMarks;
  const creasePatternMarks = collapseMarks.creasePattern ?? drawnMarks?.creasePattern ?? null;
  const swivelOffered = swivelMarks.offered;
  // A partial precrease's line on each pane, and its points along it.
  const along = useMemo(
    () => foldAlongOverlay(preview.extent, toolState.extent, toolState.extentPicks),
    [preview.extent, toolState.extent, toolState.extentPicks]
  );
  // A swivel's pivot once its vertex is drawn in its place.
  const shownPicks = foldShownPicks(toolState, preview, swivelMarks.hovered !== null);
  // The point a click on the folded pane would take, marked on the crease pattern before the click,
  // and on a 3D state, the picks before it as that click would leave them.
  const [foldedEcho, setFoldedEcho] = useState<FoldPick | null>(null);
  const [foldedRetaken, setFoldedRetaken] = useState<readonly FoldPick[] | null>(null);
  // On a 3D state the picks, the hover and the echo are placed through the picture's map, and the located line drawn over it.
  const foldedMap = view.placed ? placedPicks.map : paneSpread.map;
  const foldedLocated = view.placed ? (placedOverlays.located ?? undefined) : located;
  const overlayFor = useCallback(
    (pane: FoldPaneId, echo: FoldPick | null = null, retaken: readonly FoldPick[] | null = null) =>
      (hovered: FoldHit | null) =>
        inks
          ? foldPaneOverlay({
              pane,
              scene: view.scene,
              picks: shownPicks,
              hovered: hovered?.pane === pane ? hovered : null,
              echo,
              retaken,
              freeFrom,
              located: foldedLocated,
              locatedInk: placedOverlays.locatedInk,
              held: placedOverlays.held?.[pane] ?? null,
              marks: view.marks,
              inks: inks.overlay,
              tool: pane === 'folded' ? vertexMarks : creasePatternMarks,
              spread: foldedMap,
              along: along?.[pane] ?? null,
              regions: regions?.[pane] ?? null,
              offered: swivelOffered?.[pane] ?? null,
              joins: layersHover.joins,
            })
          : { points: null, strokes: null },
    [
      inks,
      view.scene,
      view.marks,
      shownPicks,
      freeFrom,
      foldedLocated,
      placedOverlays.locatedInk,
      placedOverlays.held,
      vertexMarks,
      creasePatternMarks,
      foldedMap,
      along,
      regions,
      swivelOffered,
      layersHover.joins,
    ]
  );
  // While the model turns — a drag, or the camera turning on its own — the folded pane's overlays
  // hide, and come back once it settles, placed at the frame it settled on. The tint is on the model,
  // on either drawer, and turns with it.
  const turning3d = placed.orbiting || placed.turning;
  const shownTint = posed.posed ? null : foldedTint;
  // Over a posed result the picks' marks, drawn on the state they were made on, would be out of place.
  const foldedOverlay = useMemo(
    () =>
      turning3d || posed.posed
        ? () => NO_PANE_OVERLAY
        : overlayFor('folded', placedOverlays.echo, placedOverlays.retaken),
    [overlayFor, turning3d, posed.posed, placedOverlays.echo, placedOverlays.retaken]
  );
  const creaseOverlay = useMemo(
    () => overlayFor('crease-pattern', foldedEcho, foldedRetaken),
    [overlayFor, foldedEcho, foldedRetaken]
  );
  // The vertices where Collapse's creases do not fold, as Edit's canvas marks them; on the folded pane, hidden
  // with its overlays.
  const foldedDiagnostics =
    turning3d || posed.posed || resolvingOrder ? null : collapseMarks.diagnostics?.folded;
  const creaseDiagnostics = collapseMarks.diagnostics?.['crease-pattern'];

  // --- The letters the step's sentence names its references by, on the folded pane.
  const letters = useFoldStepLetters(session, toolView, preview, picking, foldedMap);

  // --- The tool window, and the root chooser over the folded pane.
  const sequence = useWorkspaceStore((state) => shownFoldSequence(state)?.document ?? null);
  const marksHere = marksMadeAt(sequence, session.cursorId).length;
  const woven = useFoldWovenInterval(preview.section);
  // The folded pane's hover: a woven section's stack, a petal fold's flap, a
  // swivel's line; the crease pattern's, the flap and the line.
  const { onHover: onWovenHover } = woven;
  const { onHover: onPetalHover } = petalMarks;
  const { onHover: onSwivelHover } = swivelMarks;
  const { onHover: onSquashHover } = squashMarks;
  const { onFoldedHover: onRepeatFoldedHover, onCreaseHover: onRepeatCreaseHover } = repeatMarks;
  const { onCreaseHover: onPlacedCreaseHover } = placedOverlays;
  const { onFoldedHover: onCollapseFoldedHover, onCreaseHover: onCollapseCreaseHover } =
    collapseMarks;
  const onFoldedHover = useCallback(
    (hit: FoldHit | null) => {
      onWovenHover(hit);
      onPetalHover(hit);
      onSwivelHover(hit);
      onSquashHover(hit);
      setFoldedEcho((was) => foldHoverEcho(hit, was));
      setFoldedRetaken((was) => foldHoverRetaken(hit, was));
      onRepeatFoldedHover(hit);
      onCollapseFoldedHover(hit);
    },
    [
      onWovenHover,
      onPetalHover,
      onSwivelHover,
      onSquashHover,
      onRepeatFoldedHover,
      onCollapseFoldedHover,
    ]
  );
  const onCreaseHover = useCallback(
    (hit: FoldHit | null) => {
      onPetalHover(hit);
      onSwivelHover(hit);
      onRepeatCreaseHover(hit);
      onPlacedCreaseHover(hit);
      onCollapseCreaseHover(hit);
    },
    [onPetalHover, onSwivelHover, onRepeatCreaseHover, onPlacedCreaseHover, onCollapseCreaseHover]
  );
  // While a refused line's retake is answered, the window holds the refused line's answer, dimmed: it keeps its height.
  const windowPreview = foldWindowShown(preview);
  const reverseView = foldReverseWindowView(toolState, windowPreview);
  const crimpView = foldCrimpWindowView(toolState, windowPreview);
  const tuckView = foldTuckWindowView(toolState, windowPreview);
  const vertexView = foldVertexWindowView(toolState, windowPreview);
  const sinkView = foldSinkWindowView(toolState, windowPreview, view.scene?.view.flipped ?? false);
  // Why the step in hand cannot be made here, and an insert under way, which takes the window's
  // dock over: the binding the strip and the Step pane read too.
  const insert = useFoldInsert();
  const windowModel = foldInsertWindow(
    t,
    foldToolWindow(
      t,
      {
        tool: toolState.tool,
        lineMode: toolState.lineMode,
        freeLineSnap: toolState.freeLineSnap,
        readOnly,
        picks: toolState.picks.length,
        preview: foldWindowPreview(toolState, windowPreview, woven.interval, queued, sheetScale),
        divide: { settings: toolState.divide, marks: marksHere },
        ...(reverseView ? { reverse: reverseView } : {}),
        secondLineMode: toolState.secondLineMode,
        ...(toolState.tool === 'pleat' && toolState.swapped
          ? { pleatEnd: 'mountain' as const }
          : {}),
        ...(crimpView ? { crimp: crimpView } : {}),
        ...(tuckView ? { tuck: tuckView } : {}),
        ...(vertexView ? { vertex: vertexView } : {}),
        ...(sinkView ? { sink: sinkView } : {}),
        extent: { mode: toolState.extent, picked: toolState.extentPicks.length },
        rotate: { rotation: toolState.rotation },
        // On a 3D state Rotate turns the model in 3D: the window is the 3D one (fold-3d-hold-still.md §5).
        ...(placed.turnWindow ? { rotate3d: placed.turnWindow } : {}),
        ...(preview.unfold ? { unfold: preview.unfold.view } : {}),
        ...(preview.repeat ? { repeat: preview.repeat.view } : {}),
        ...(preview.adjustOrder ? { adjustOrder: preview.adjustOrder.view } : {}),
        ...(preview.creaseCollapse
          ? { creaseCollapse: { ...preview.creaseCollapse.view, layerOrder: constrain } }
          : {}),
      },
      {
        ...verbs,
        setDivide: tools.setDivide,
        otherKind: verbs.setReverseKind,
        tuckTarget: verbs.tuckTarget,
        setRotation: tools.setRotation,
        ...(placed.turnWindow ? { rotate3d: placed.turnWindow } : {}),
        ...(preview.unfold ? { unfold: preview.unfold.verbs } : {}),
        ...(preview.repeat ? { repeat: preview.repeat.verbs } : {}),
        ...(preview.creaseCollapse ? { creaseCollapse: preview.creaseCollapse.verbs } : {}),
      },
      { coarse, alt: altModifierLabel(), keyLabel }
    ),
    insert
  );
  // The chooser over the folded pane: the deepest choice with more than one answer.
  const choice = foldCanvasChoice(preview, toolState);
  const bounds = chooserBounds(preview, view.scene);
  const chooser: CpToolOptionWindow | null =
    choice && bounds && !resolvingOrder
      ? {
          bounds,
          index: choice.index,
          count: choice.count,
          note: foldChoiceNote(t, choice.kind, chooserKeys(keyLabel, coarse)),
          onStep: (delta) => verbs.stepChoice(delta),
          onApply: () => verbs.commit(),
          onCancel: () => verbs.cancel(),
        }
      : null;

  const showFolded = !phone || phonePane === 'folded';
  const showCreases = !phone || phonePane === 'crease-pattern';
  const paneProps = {
    style,
    framingKey,
    inset,
    wheelGesture,
    snapRadius,
    inkKey: theme.name,
    onPick: resolvingOrder ? () => {} : verbs.pick,
  };

  return (
    <div className={styles.root} data-fold-canvas="">
      <div className={styles.viewport} ref={setViewport}>
        <div className={styles.panes} data-split={showFolded && showCreases ? '' : undefined}>
          {showFolded && (
            <FoldPane
              ref={folded}
              pane="folded"
              revealGesture={reveal.gesture}
              spreadRenderer={paneSpread.renderer}
              spreadDisplay={display}
              preparing={paneSpread.status === 'preparing' || view.pickingStatus === 'preparing'}
              scene={placed.paperScene}
              ink={paint.folded.ink}
              tint={shownTint}
              offset={placed.offset ?? paint.folded.offset}
              contentBounds={
                placed.contentBounds ?? paneSpread.bounds ?? paint.folded.contentBounds
              }
              keepInViewKey={
                placed.keepInViewKey ??
                (shownSpread?.kind === 'connected' && !paneSpread.bounds
                  ? null
                  : paint.folded.keepInView)
              }
              keepInViewBounds={
                placed.contentBounds ?? paneSpread.bounds ?? paint.folded.formBounds
              }
              hitTest={(at, radii) => (posed.posed ? null : verbs.hitTest('folded', at, radii))}
              overlay={resolvingOrder ? () => NO_PANE_OVERLAY : foldedOverlay}
              diagnosticMarkers={foldedDiagnostics?.markers ?? null}
              diagnosticWedges={foldedDiagnostics?.wedges ?? null}
              onHover={onFoldedHover}
              onZoomPercentChange={setZoomPercent}
              onActivate={placed.settle}
              placed={{
                layer: placed.layer,
                floor: placed.floor,
                orbit: placed.orbit,
                onCanvas: placed.onCanvas,
                picture: placed.picture,
                rings: placed.rings,
                chrome: placed.cube && (
                  <FoldViewCubeCorner>
                    <SimulatorViewCube {...placed.cube} placement="bottom-left" />
                  </FoldViewCubeCorner>
                ),
              }}
              layers={
                turning3d
                  ? undefined
                  : (camera) => (
                      <>
                        {(paneSpread.status === 'unavailable' ||
                          placed.spreadStatus === 'unavailable' ||
                          view.pickingStatus === 'error') && (
                          <ViewportStatusReadout>
                            {t(
                              'panels:fold.spread.unavailable',
                              'Spread unavailable for this state'
                            )}
                          </ViewportStatusReadout>
                        )}
                        {inks && (
                          <FoldActionLayer
                            action={resolvingOrder ? null : preview.action}
                            arrows={arrows}
                            // On a 3D picture, the arrow as the picture draws it; the letters are the state the tools pick on's.
                            placed={placedArrow}
                            creases={
                              resolvingOrder || posed.posed ? undefined : vertexGuides.placedCreases
                            }
                            letters={posed.posed ? undefined : letters}
                            view={camera}
                            style={style}
                            cells={view.scene?.subfaces ?? []}
                            ground={inks.ground}
                          />
                        )}
                        {/* A phone's pane is narrow and the tool window covers its bottom: the chooser stays in view. */}
                        <ToolOptionLayer
                          option={chooser}
                          view={camera}
                          keepInView={phone ? { coveredBottom: inset?.bottom ?? 0 } : undefined}
                        />
                      </>
                    )
              }
              ariaLabel={
                placed.placed
                  ? t(
                      'panels:fold.canvas.foldedLabel3d',
                      'The folded model in 3D. Drag to turn it, {{modifier}}-drag or middle-drag to pan, scroll to zoom.',
                      { modifier: primaryModifierLabel() }
                    )
                  : t(
                      'panels:fold.canvas.foldedLabel',
                      'The folded form. Click its points and creases to locate a fold; drag to pan, scroll to zoom.'
                    )
              }
              {...paneProps}
            />
          )}
          {showCreases && (
            <FoldPane
              ref={creases}
              pane="crease-pattern"
              scene={null}
              creases={cpStrokes}
              // Each crease standing short of flat badged with its angle, as Edit's canvas badges it.
              layers={(camera) => (
                <FoldCreaseAngleBadges lines={paint.creasePattern.lines} view={camera} />
              )}
              contentBounds={paint.creasePattern.contentBounds}
              keepInViewKey={paint.creasePattern.keepInView}
              hitTest={(at, radii) => verbs.hitTest('crease-pattern', at, radii)}
              overlay={creaseOverlay}
              diagnosticMarkers={creaseDiagnostics?.markers ?? null}
              diagnosticWedges={creaseDiagnostics?.wedges ?? null}
              onHover={onCreaseHover}
              onZoomPercentChange={showFolded ? undefined : setZoomPercent}
              ariaLabel={t(
                'panels:fold.canvas.creasePatternLabel',
                'The crease pattern so far, front up. Click its points and creases to locate a fold.'
              )}
              {...paneProps}
            />
          )}
        </div>
        <FoldViewportToolbar
          zoomPercent={zoomPercent}
          camera={camera}
          display={display}
          onDisplay={setFoldPaneDisplay}
          spread={spread?.toggle ?? null}
          adjustSpread={reveal.action}
          phoneGroups={phoneGroups}
          sendToEdit={sendToEdit}
          views={viewActions}
        />
      </div>
      {importChoice ? (
        <FoldImportOrderChooser
          container={viewport}
          inspection={inspection}
          onFrame={setToolWindowFrame}
        />
      ) : (
        <FoldToolWindow
          inspection={inspection}
          resolution={preview.orderResolution}
          acceptOrder={verbs.acceptOrder}
          constrain={constrain}
          orderReady={
            !!preview.step &&
            !!preview.landed &&
            !preview.landing &&
            !preview.refused &&
            !session.readOnly
          }
          container={viewport}
          model={windowModel}
          tool={toolState.tool}
          keyLabel={keyLabel}
          onFrame={setToolWindowFrame}
        />
      )}
    </div>
  );
}
