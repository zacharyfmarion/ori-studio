import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
// The analytics modules themselves, not the `../analytics` barrel: the analytics runtime
// reads this store, and the barrel re-exports the runtime, so importing it here closes a
// cycle that Rollup cannot order once the landing and the workspace are separate chunks.
import { ANALYTICS_EVENTS, bucketCount, CP_SNAP_RADIUS_BUCKETS } from '../analytics/events';
import { track } from '../analytics/runtime';
import { creasePatternLineWidthBucket } from '../analytics/trackCreasePatternExport';
import {
  normalizeDiagramExportSettings,
  type DiagramExportSettings,
} from '../diagram/export/diagramExportSettings';
import {
  DEFAULT_DIAGRAM_LINE_TYPE,
  isDiagramLineType,
  type DiagramLineType,
} from '../diagram/annotate/lineTypes';
import { isAnnotationColor } from '../diagram/annotate/annotationColors';
import {
  normalizeFoldVideoSettings,
  type FoldVideoSettings,
  type FoldVideoSource,
} from '../fold/video/foldVideoSettings';
import {
  PLAIN_TEXT_STYLE,
  readTextStyle,
  sameTextStyle,
  type TextStyle,
} from '../diagram/annotate/textStyle';
import { circleDrawingMode, type CircleDrawingMode } from '../diagram/annotate/circleDrawing';
import { diagramLineMode, lineModeName, type DiagramLineMode } from '../diagram/annotate/lineMode';
import { isStarFill, type DiagramStarFill } from '../diagram/annotate/starFill';
import { isPushShape, type DiagramPushShape } from '../diagram/annotate/pushShape';
import {
  hasCoarsePointer,
  resolveCpSnapRadius,
  subscribeCoarsePointer,
} from '../lib/cpSnapRadiusSetting';
import { clampOristudioCpFineLineWidth } from '../lib/creasePatternViewport';
import {
  DEFAULT_BP_PACKING_VIEW_LAYERS,
  DEFAULT_BP_TREE_VIEW_LAYERS,
  setBpPackingLayerVisibility,
  setBpTreeLayerVisibility,
  type BpPackingViewLayerKey,
  type BpPackingViewLayers,
  type BpTreeViewLayerKey,
  type BpTreeViewLayers,
} from '../lib/oristudioBpViewportSettings';
import {
  normalizePaperStylePreset,
  paperPresetKey,
  parsePaperStylePreset,
  userPaperPresetKey,
  type PaperPresetParseResult,
  type PaperStylePreset,
} from '../lib/paper/paperPresets';
import {
  DEFAULT_PAPER_STYLE,
  effectivePaperStyle,
  paperStyleEquals,
  setPaperStyleField as withPaperStyleField,
  type PaperStyle,
  type PaperStyleField,
  type PaperStyleOverrides,
  type PaperStyleValue,
} from '../lib/paper/paperStyle';
import {
  DEFAULT_PAPER_EXPORT_MARKS,
  normalizePaperExportMarks,
  normalizePaperExportMemory,
  normalizePaperExportSettings,
  PAPER_EXPORT_STYLE_SLOT,
  paperExportFromSimulatorSettings,
  paperExportMemoryOf,
  persistedPaperExport,
  type PaperExportKind,
  type PaperExportMarks,
  type PaperExportMemory,
  type PaperExportSettings,
  type PaperExportStyleChoice,
} from '../lib/paperExportSettings';
import {
  normalizePaperStyleSettings,
  paperStyleFromSimulatorSettings,
  persistedPaperStyleSettings,
  type PaperStyleSettings,
  type PaperStyleSlot,
} from '../lib/paperStyleSettings';
import {
  readBoolean,
  readJson,
  readNumber,
  readOptionalBoolean,
  readString,
  removeKey,
  storageKey,
  STORAGE_KEYS,
  writeBoolean,
  writeJson,
  writeNumber,
  writeOptionalBoolean,
  writeString,
} from '../lib/storage';
import type { WheelGesturePreference } from '../lib/wheelGesture';
import type { LayerSpreadOptions } from '../cp-workspace/folded/foldedLayerSpread';
import { readLayerSpread, writeLayerSpread } from '../cp-workspace/folded/layerSpreadSettings';
import { NEWER } from '../lib/documentFile';

export type SettingsTab =
  'general' | 'appearance' | 'paper' | 'shortcuts' | 'workspace' | 'diagram';

const SHOW_WELCOME_ON_STARTUP_KEY = storageKey(STORAGE_KEYS.showWelcomeOnStartup);
const CP_DETECT_SUGGESTIONS_KEY = storageKey(STORAGE_KEYS.cpDetectSuggestions);
const FOLD_WARNING_KEY = storageKey(STORAGE_KEYS.foldWarning);
const ANALYTICS_ENABLED_KEY = storageKey(STORAGE_KEYS.analyticsEnabled);
const CP_WHEEL_GESTURE_KEY = storageKey(STORAGE_KEYS.cpWheelGesture);
const CP_SNAP_RADIUS_KEY = storageKey(STORAGE_KEYS.cpSnapRadius);
const CP_AUX_LINE_WIDTH_KEY = storageKey(STORAGE_KEYS.cpAuxLineWidth);
const CP_AUX_LINES_VISIBLE_KEY = storageKey(STORAGE_KEYS.cpAuxLinesVisible);
const REFERENCES_AUTO_PLAY_FOLDS_KEY = storageKey(STORAGE_KEYS.referencesAutoPlayFolds);
const REFERENCES_SHOW_AUX_CREASES_KEY = storageKey(STORAGE_KEYS.referencesShowAuxCreases);
const PAPER_STYLE_KEY = storageKey(STORAGE_KEYS.paperStyle);
const PAPER_EXPORT_KEY = storageKey(STORAGE_KEYS.paperExport);
const CP_FOLDED_FIGURE_KEY = storageKey(STORAGE_KEYS.creasePatternFoldedFigure);
const DIAGRAM_EXPORT_KEY = storageKey(STORAGE_KEYS.diagramExport);
const FOLD_VIDEO_EXPORT_KEYS: Record<FoldVideoSource, string> = {
  fold: storageKey(STORAGE_KEYS.foldVideoExport),
  diagram: storageKey(STORAGE_KEYS.diagramVideoExport),
};
const DIAGRAM_ANNOTATE_SNAP_KEY = storageKey(STORAGE_KEYS.diagramAnnotateSnap);
const DIAGRAM_ANNOTATE_LINE_TYPE_KEY = storageKey(STORAGE_KEYS.diagramAnnotateLineType);
const DIAGRAM_ANNOTATE_LINE_COLOR_KEY = storageKey(STORAGE_KEYS.diagramAnnotateLineColor);
const DIAGRAM_ANNOTATE_TEXT_STYLE_KEY = storageKey(STORAGE_KEYS.diagramAnnotateTextStyle);
const DIAGRAM_ANNOTATE_CIRCLE_MODE_KEY = storageKey(STORAGE_KEYS.diagramAnnotateCircleMode);
const DIAGRAM_ANNOTATE_LINE_MODE_KEY = storageKey(STORAGE_KEYS.diagramAnnotateLineMode);
const DIAGRAM_ANNOTATE_STAR_FILL_KEY = storageKey(STORAGE_KEYS.diagramAnnotateStarFill);
const DIAGRAM_ANNOTATE_SHADE_COLOR_KEY = storageKey(STORAGE_KEYS.diagramAnnotateShadeColor);
const DIAGRAM_ANNOTATE_PUSH_SHAPE_KEY = storageKey(STORAGE_KEYS.diagramAnnotatePushShape);
const DIAGRAM_REFERENCES_MARKS_KEY = storageKey(STORAGE_KEYS.diagramReferencesMarks);
const DIAGRAM_FOLD_MERGE_PRECREASES_KEY = storageKey(STORAGE_KEYS.diagramFoldMergePrecreases);
const DIAGRAM_AUTO_FOLD_LINES_KEY = storageKey(STORAGE_KEYS.diagramAutoFoldLines);
const SIMULATOR_SETTINGS_KEY = storageKey(STORAGE_KEYS.simulatorSettings);

/**
 * Anything unrecognised — absent, stale, hand-edited — reads as the default.
 *
 * The key is only ever written by picking a radio, so a stored `'pan'` is an
 * explicit choice and keeps panning across this default moving to `'zoom'`. An
 * absent key means nobody chose, and follows the default wherever it goes.
 */
function readCpWheelGesture(): WheelGesturePreference {
  return readString(CP_WHEEL_GESTURE_KEY) === 'pan' ? 'pan' : 'zoom';
}

/** The line type Annotate last drew in; valley when none was chosen, or the key reads as nothing it knows. */
function readDiagramAnnotateLineType(): DiagramLineType {
  const stored = readString(DIAGRAM_ANNOTATE_LINE_TYPE_KEY);
  return isDiagramLineType(stored) ? stored : DEFAULT_DIAGRAM_LINE_TYPE;
}

/** The fill Annotate's Star tool last laid (Revision 3); filled when none was chosen, or the key reads as no fill. */
function readDiagramAnnotateStarFill(): DiagramStarFill {
  const stored = readString(DIAGRAM_ANNOTATE_STAR_FILL_KEY);
  return isStarFill(stored) ? stored : 'black';
}

function readDiagramAnnotatePushShape(): DiagramPushShape {
  const stored = readString(DIAGRAM_ANNOTATE_PUSH_SHAPE_KEY);
  return isPushShape(stored) ? stored : 'fishtail';
}

/** The colour Annotate last drew a solid line in (17a); the style's ink — null — when none was chosen, or the key reads as no colour. */
function readDiagramAnnotateLineColor(): string | null {
  const stored = readString(DIAGRAM_ANNOTATE_LINE_COLOR_KEY);
  return isAnnotationColor(stored) ? stored : null;
}

function readDiagramAnnotateShadeColor(): string | null {
  const stored = readString(DIAGRAM_ANNOTATE_SHADE_COLOR_KEY);
  return isAnnotationColor(stored) ? stored : null;
}

function readFoldVideoSettings(source: FoldVideoSource): FoldVideoSettings {
  return normalizeFoldVideoSettings(
    readJson<unknown>(FOLD_VIDEO_EXPORT_KEYS[source], null),
    source
  );
}

/**
 * The radius someone actually chose, or `null` when nobody has.
 *
 * The key is only ever written by the settings field, so its absence is the
 * whole difference between "picked 10" and "never picked" — which is what lets
 * the coarse-pointer default move without overwriting a number set on a desktop.
 * Unreadable degrades the same way absent does: a hand-edited key is not a
 * choice either.
 */
function storedCpSnapRadius(): number | null {
  const stored = readNumber(CP_SNAP_RADIUS_KEY, Number.NaN);
  return Number.isFinite(stored) ? stored : null;
}

/** A choice if there is one; otherwise the default this pointer deserves. */
function readCpSnapRadius(): number {
  return resolveCpSnapRadius(storedCpSnapRadius(), hasCoarsePointer());
}

/**
 * The aux line width someone set, or `null` while it follows Line width. As
 * with the snap radius, the key is only written by the View pane's field, so
 * its absence is what "never set" means; an unreadable value is not a choice
 * either.
 */
function readCpAuxLineWidth(): number | null {
  const stored = readNumber(CP_AUX_LINE_WIDTH_KEY, Number.NaN);
  return Number.isFinite(stored) ? clampOristudioCpFineLineWidth(stored) : null;
}

function persistPaperStyle(settings: PaperStyleSettings): void {
  writeJson(PAPER_STYLE_KEY, persistedPaperStyleSettings(settings));
}

/**
 * The persisted style, or — on the one read where there is none — a display
 * style seeded from the simulator settings that held the colours before there
 * was a style.
 *
 * A seed that carries the user's colours is written at once: the simulator
 * slice rewrites its own key without those retired fields on its next edit, so
 * the source does not survive to a second read. A seed that amounts to the
 * defaults is not written, so a user who never touched them keeps following
 * any later change to the defaults, the way an absent preference does
 * elsewhere here.
 */
function readPaperStyleSettings(): PaperStyleSettings {
  const stored = readJson<unknown>(PAPER_STYLE_KEY, null);
  if (stored !== null) return normalizePaperStyleSettings(stored);
  const seeded: PaperStyleSettings = {
    ...normalizePaperStyleSettings(null),
    display: paperStyleFromSimulatorSettings(readJson<unknown>(SIMULATOR_SETTINGS_KEY, null)),
  };
  if (!paperStyleEquals(seeded.display, DEFAULT_PAPER_STYLE)) persistPaperStyle(seeded);
  return seeded;
}

/**
 * Every kind's remembered export options (`normalizePaperExportMemory`: a
 * single object from before the split seeds every kind), or — on the one read
 * where there is nothing — every kind's first-run options
 * (`paperExportMemoryOf`) seeded from the simulator settings' retired
 * `exportBackground`.
 *
 * Written at once when the seed differs from the defaults, for the same reason
 * the style's seed is: the simulator slice rewrites its own key without the
 * retired field on its next edit, so the source does not survive to a second
 * read. A seed that is the defaults is not written.
 */
function readPaperExportMemory(): PaperExportMemory {
  const stored = readJson<unknown>(PAPER_EXPORT_KEY, null);
  if (stored !== null) return normalizePaperExportMemory(stored);
  const seeded = paperExportFromSimulatorSettings(readJson<unknown>(SIMULATOR_SETTINGS_KEY, null));
  const memory = paperExportMemoryOf(seeded);
  if (seeded.background !== null) writeJson(PAPER_EXPORT_KEY, persistedPaperExport(memory));
  return memory;
}

/**
 * What the folded figure beside a crease pattern was last saved or shared
 * with: its style — the export slot until one is saved — and its layer spread,
 * off until one is (decision 5). Read from `{ style, spread }`; a store from
 * before there was a spread, `{ style }`, has it off. A spread that does not
 * read here — damaged, or a newer build's — is off too: this is a dialog's
 * starting point, not a document, and the next save writes this build's.
 */
export function readCreasePatternFoldedFigure(stored: unknown): {
  style: PaperExportStyleChoice;
  spread: LayerSpreadOptions | null;
} {
  const record =
    stored && typeof stored === 'object' ? (stored as { style?: unknown; spread?: unknown }) : null;
  const style = record?.style;
  const spread = readLayerSpread(record?.spread);
  return {
    style: typeof style === 'string' && style.length > 0 ? style : PAPER_EXPORT_STYLE_SLOT,
    spread: spread && spread !== NEWER ? spread : null,
  };
}

/** The style a slot edits: export starts from display the moment it stops following. */
function slotStyle(settings: PaperStyleSettings, slot: PaperStyleSlot): PaperStyle {
  return slot === 'export' ? (settings.export ?? settings.display) : settings.display;
}

function withSlotStyle(
  settings: PaperStyleSettings,
  slot: PaperStyleSlot,
  style: PaperStyle
): PaperStyleSettings {
  return slot === 'export' ? { ...settings, export: style } : { ...settings, display: style };
}

/** The settings with one slot's remembered preset replaced. */
function withAppliedPreset(
  settings: PaperStyleSettings,
  slot: PaperStyleSlot,
  key: string | null
): PaperStyleSettings {
  return { ...settings, appliedPreset: { ...settings.appliedPreset, [slot]: key } };
}

/**
 * A field write to one slot. Editing the export slot while it still follows
 * display forks it, so the preset display was showing forks with it: the copy
 * came from that preset and is about to differ from it, which is exactly what
 * "modified" means.
 */
function withSlotEdit(
  settings: PaperStyleSettings,
  slot: PaperStyleSlot,
  style: PaperStyle
): PaperStyleSettings {
  const next = withSlotStyle(settings, slot, style);
  if (slot !== 'export' || settings.export !== null) return next;
  return withAppliedPreset(next, 'export', settings.appliedPreset.display);
}

/** Presets are keyed by name: saving under a taken name replaces that preset in place. */
function withPreset(presets: PaperStylePreset[], preset: PaperStylePreset): PaperStylePreset[] {
  const index = presets.findIndex((existing) => existing.name === preset.name);
  if (index === -1) return [...presets, preset];
  return presets.map((existing, i) => (i === index ? preset : existing));
}

interface SettingsState {
  isSettingsOpen: boolean;
  settingsInitialTab: SettingsTab | null;
  bpTreeLayers: BpTreeViewLayers;
  bpPackingLayers: BpPackingViewLayers;
  /** Whether a cold start lands on the welcome screen (vs. straight into Edit). */
  showWelcomeOnStartup: boolean;
  /**
   * Whether to warn before folding a crease pattern with flat-foldability
   * violations (Oriedita's `ApplicationModel.foldWarning`, inverted: here `true`
   * means "warn"). The dialog's "Don't show this again" checkbox sets this false.
   */
  foldWarningEnabled: boolean;
  /**
   * Whether product analytics (PostHog) may capture. Opt-out preference, default
   * on. The analytics runtime reacts to this to opt in/out of the client; it is
   * a no-op when analytics never initialized (no build-time key).
   */
  analyticsEnabled: boolean;
  /**
   * Whether a reference image added to the Edit canvas that looks like a
   * crease pattern gets the "Detect creases" offer. Default on; the offer's
   * own × only retires one image, this retires the feature.
   */
  cpDetectSuggestions: boolean;
  /**
   * What an *unmodified* scroll or two-finger drag does on the crease-pattern
   * canvas. `'zoom'` is the default: it is what the canvas shipped with, what
   * upstream Oriedita's canvas does, and what users asked to have back. `'pan'`
   * is the Figma model, and remains the better fit for a trackpad. Pinch and the
   * accel key zoom either way, so this only ever changes the unmodified gesture.
   */
  cpWheelGesture: WheelGesturePreference;
  /**
   * How close the pointer has to come to a vertex, crease or grid point before
   * drawing snaps to it, in Oriedita model units — the paper is 400 across.
   * Upstream's `mouseRadius`, same unit and same bounds, so the number means the
   * same thing in both apps.
   */
  cpSnapRadius: number;
  /**
   * How wide Edit draws its aux lines, in Line width's units, or `null` while
   * it follows Line width (`resolveOristudioCpAuxLineWidth`). App-wide, where
   * Line width is saved with the project: it is how this person likes to see a
   * crease pattern, as Oriedita keeps `auxLineWidth` in its preferences.
   */
  cpAuxLineWidth: number | null;
  /**
   * Whether Edit's canvas draws its aux lines — Oriedita's View ▸ Show aux
   * lines (`displayAuxLines`), app-wide as upstream keeps it. Drawing only:
   * a hidden aux line still snaps and selects, as upstream's does.
   */
  cpAuxLinesVisible: boolean;
  /**
   * Play a step's fold as soon as its card is reached in the References
   * workspace. Off by default (Zach, 2026-09-21, reversing the 2026-09-16
   * call to play on arrival): the paper moves when asked, and a reader who
   * wants it moving under the arrow keys has the switch. A turn-over plays
   * on arrival either way — see `FoldTransport.setScene`.
   */
  referencesAutoPlayFolds: boolean;
  /**
   * Whether the References workspace draws the pattern's auxiliary lines, or
   * `null` while it follows the paper style's own switch
   * (`auxCreases.visible`). A view option in the way a folded figure's
   * Properties are: set, it holds whatever the style says; reset, it follows
   * the style again. See `cp-workspace/references/referencesAuxCreases.ts`.
   */
  referencesShowAuxCreases: boolean | null;
  /**
   * The app-wide paper style every surface that draws paper reads: a display
   * style, an export style that is `null` while it follows display, and the
   * user's saved presets. Per-object overrides live on the document objects,
   * not here. See `implementation-plans/unified-paper-style-and-export.md`.
   */
  paperStyle: PaperStyleSettings;
  /**
   * What each kind of paper export was last saved with (X6): format, style,
   * page and PNG density. Export options rather than style: the same picture
   * goes out on any page. The export dialog is their only editor.
   */
  paperExport: PaperExportMemory;
  /**
   * Which style the folded figure beside a crease pattern is drawn in: the
   * export slot or a preset. Shared by the crease-pattern export and the share
   * card, and apart from the folded figure's own export (X12).
   */
  creasePatternFoldedFigureStyle: PaperExportStyleChoice;
  /**
   * The layer spread that figure was last saved or shared with, or null for
   * none: what the export and the share card open on, shared by both as the
   * style is (decision 5). Off until a spread is saved.
   */
  creasePatternFoldedFigureSpread: LayerSpreadOptions | null;
  /** What the Diagram's export last wrote, and how; the export dialog is its only editor. */
  diagramExport: DiagramExportSettings;
  /** How the last video from Fold and the last from the Diagram were made; their export window is the only editor. */
  foldVideoExport: Record<FoldVideoSource, FoldVideoSettings>;
  /**
   * Whether Annotate snaps a circle, a right angle, a callout's point and a
   * line's ends to the picture's points within Edit's snap radius (decision
   * 9; an arrow never snaps). On by default;
   * ⌘ (Ctrl) places one freely while it is on, and the Step pane's switch,
   * for a finger, turns it off.
   */
  diagramAnnotateSnap: boolean;
  /**
   * The line Annotate's Line tool and Angle Bisector draw (15a): the tool hint’s
   * Line Type, and the keys that pick it. Kept as you left it, as Edit's is.
   */
  diagramAnnotateLineType: DiagramLineType;
  /**
   * The colour a new solid line is drawn in (17a): the colour select beside
   * the tool hint’s Line Type while Solid is the type. Null is the style's arrow
   * ink. Kept as you left it, as the type is.
   */
  diagramAnnotateLineColor: string | null;
  /**
   * The style a new label is set in (17b): the tool hint’s Text Style while the
   * Label tool is in hand — a colour, Bold, a halo and a size. Today's look
   * until one is chosen; kept as you left it, as the line's colour is.
   */
  diagramAnnotateTextStyle: TextStyle;
  /**
   * The fill a new star is laid with (Revision 3, R3-4 C): the tool hint’s Fill
   * while the Star tool is in hand, Filled or Outline. Filled until one is
   * chosen; kept as you left it, as the line's type is.
   */
  diagramAnnotateStarFill: DiagramStarFill;
  /**
   * The colour a new shade is laid in: the tool hint’s Shade Color while the
   * Shade tool is in hand. Null is Auto, worked out from the diagram's paper.
   * Kept as you left it, as the line's colour is.
   */
  diagramAnnotateShadeColor: string | null;
  /**
   * The shape a new push arrow is laid in: the tool window's Shape while the
   * Push Arrow tool is in hand. Lang's fishtail until Straight is chosen;
   * kept as you left it, as the star's fill is.
   */
  diagramAnnotatePushShape: DiagramPushShape;
  /** Shared creation mode for all circular tools. Bounds until the author chooses Center. */
  diagramAnnotateCircleMode: CircleDrawingMode;
  /**
   * How the Line tool locates its line: the tool window's Locate line, a free
   * line by its two ends or an axiom's line — Axiom 2's, 3's or 4's. Free
   * until another is chosen; kept as you left it.
   */
  diagramAnnotateLineMode: DiagramLineMode;
  /**
   * Which of a References card's marks the Diagram's References browser
   * pulls (17d, RM4): its letters and its reference lines, as its Show menu
   * left them — both until one is hidden, as in export. A hidden mark is not
   * pulled. Kept as you left it.
   */
  diagramReferencesMarks: PaperExportMarks;
  /**
   * Whether a pull from Fold makes a precrease and its mirror image one
   * Diagram step (`diagram/fold/foldPrecreaseMerge.ts`): the From Fold…
   * browser's Merge symmetric precreases, which Send steps to Diagram follows
   * too. On until it is turned off; kept as you left it.
   */
  diagramFoldMergePrecreases: boolean;
  /**
   * Whether the Diagram draws each step's fold lines as steps are added
   * (`diagram/foldLines/`), for a diagram that does not say itself. Null until
   * the author is asked, the first time there are any to draw, or sets it here.
   */
  diagramAutoFoldLines: boolean | null;
  /** They closed that question without an answer: it waits until the app is next opened. Not kept. */
  diagramAutoFoldLinesPutOff: boolean;
  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
  setBpTreeLayer: (layer: BpTreeViewLayerKey, visible: boolean) => void;
  setBpPackingLayer: (layer: BpPackingViewLayerKey, visible: boolean) => void;
  setShowWelcomeOnStartup: (value: boolean) => void;
  setFoldWarningEnabled: (value: boolean) => void;
  setAnalyticsEnabled: (value: boolean) => void;
  setCpDetectSuggestions: (value: boolean) => void;
  setCpWheelGesture: (value: WheelGesturePreference) => void;
  setCpSnapRadius: (value: number) => void;
  setCpAuxLineWidth: (value: number) => void;
  setCpAuxLinesVisible: (value: boolean) => void;
  setReferencesAutoPlayFolds: (value: boolean) => void;
  setDiagramAnnotateSnap: (value: boolean) => void;
  setDiagramAnnotateLineType: (value: DiagramLineType) => void;
  /** Null for the style's ink. */
  setDiagramAnnotateLineColor: (value: string | null) => void;
  /** One option or more of the next label's style, the rest as they were. */
  setDiagramAnnotateTextStyle: (value: Partial<TextStyle>) => void;
  setDiagramAnnotateCircleMode: (value: CircleDrawingMode) => void;
  setDiagramAnnotateLineMode: (value: DiagramLineMode) => void;
  setDiagramAnnotateStarFill: (value: DiagramStarFill) => void;
  setDiagramAnnotateShadeColor: (value: string | null) => void;
  setDiagramAnnotatePushShape: (value: DiagramPushShape) => void;
  setDiagramReferencesMarks: (value: PaperExportMarks) => void;
  setDiagramFoldMergePrecreases: (value: boolean) => void;
  setDiagramAutoFoldLines: (value: boolean) => void;
  putOffDiagramAutoFoldLines: () => void;
  /** `null` hands the choice back to the paper style. */
  setReferencesShowAuxCreases: (value: boolean | null) => void;
  /** Write one field of a slot's style. Editing export while it follows display detaches it. */
  setPaperStyleField: <F extends PaperStyleField>(
    slot: PaperStyleSlot,
    field: F,
    value: PaperStyleValue<F>
  ) => void;
  /**
   * Write several fields of a slot's style as one update — one store change,
   * one persist — for an edit that touches a set of fields together, such as
   * a reset. Fields left out keep their values.
   */
  setPaperStyleFields: (slot: PaperStyleSlot, fields: PaperStyleOverrides) => void;
  /** Replace a slot's whole style with a preset's (a built-in or a saved one). */
  applyPaperPreset: (slot: PaperStyleSlot, preset: PaperStylePreset) => void;
  /**
   * `true` makes the export style the display style again (the export slot is
   * cleared); `false` pins the export style as a copy of display, to edit apart.
   */
  setExportPaperStyleFollowsDisplay: (follows: boolean) => void;
  /**
   * Save a slot's current style as a named preset, replacing one of the same
   * name. Display unless told otherwise. A blank name saves nothing; the
   * result says whether anything was saved.
   */
  savePaperPreset: (name: string, slot?: PaperStyleSlot) => boolean;
  removePaperPreset: (name: string) => void;
  /**
   * Add a preset from a `.json` file's text, replacing one of the same name.
   * The parse result comes back so the caller can put words to a refusal.
   */
  importPaperPreset: (json: string) => PaperPresetParseResult;
  /**
   * Keep the options an export of `kind` was just saved with, for the next
   * time the export dialog opens on that kind. Written once per saved file,
   * not per change: the dialog edits a draft, so a dialog cancelled changes
   * nothing.
   */
  rememberPaperExportOptions: (kind: PaperExportKind, options: PaperExportSettings) => void;
  /** Keep the folded figure's style and spread a crease-pattern file was saved, or a share published, with. */
  rememberCreasePatternFoldedFigure: (figure: {
    style: PaperExportStyleChoice;
    spread: LayerSpreadOptions | null;
  }) => void;
  rememberDiagramExport: (settings: DiagramExportSettings) => void;
  rememberFoldVideoExport: (source: FoldVideoSource, settings: FoldVideoSettings) => void;
}

export const useSettingsStore = create<SettingsState>()(
  devtools(
    (set, get) => ({
      isSettingsOpen: false,
      settingsInitialTab: null,
      bpTreeLayers: DEFAULT_BP_TREE_VIEW_LAYERS,
      bpPackingLayers: DEFAULT_BP_PACKING_VIEW_LAYERS,
      showWelcomeOnStartup: readBoolean(SHOW_WELCOME_ON_STARTUP_KEY, true),
      foldWarningEnabled: readBoolean(FOLD_WARNING_KEY, true),
      analyticsEnabled: readBoolean(ANALYTICS_ENABLED_KEY, true),
      cpDetectSuggestions: readBoolean(CP_DETECT_SUGGESTIONS_KEY, true),
      cpWheelGesture: readCpWheelGesture(),
      cpSnapRadius: readCpSnapRadius(),
      cpAuxLineWidth: readCpAuxLineWidth(),
      cpAuxLinesVisible: readBoolean(CP_AUX_LINES_VISIBLE_KEY, true),
      referencesAutoPlayFolds: readBoolean(REFERENCES_AUTO_PLAY_FOLDS_KEY, false),
      referencesShowAuxCreases: readOptionalBoolean(REFERENCES_SHOW_AUX_CREASES_KEY),
      paperStyle: readPaperStyleSettings(),
      paperExport: readPaperExportMemory(),
      creasePatternFoldedFigureStyle: readCreasePatternFoldedFigure(
        readJson<unknown>(CP_FOLDED_FIGURE_KEY, null)
      ).style,
      creasePatternFoldedFigureSpread: readCreasePatternFoldedFigure(
        readJson<unknown>(CP_FOLDED_FIGURE_KEY, null)
      ).spread,
      diagramExport: normalizeDiagramExportSettings(readJson<unknown>(DIAGRAM_EXPORT_KEY, null)),
      foldVideoExport: {
        fold: readFoldVideoSettings('fold'),
        diagram: readFoldVideoSettings('diagram'),
      },
      diagramAnnotateSnap: readBoolean(DIAGRAM_ANNOTATE_SNAP_KEY, true),
      diagramAnnotateLineType: readDiagramAnnotateLineType(),
      diagramAnnotateLineColor: readDiagramAnnotateLineColor(),
      diagramAnnotateTextStyle: readTextStyle(
        readJson<unknown>(DIAGRAM_ANNOTATE_TEXT_STYLE_KEY, null)
      ),
      diagramAnnotateStarFill: readDiagramAnnotateStarFill(),
      diagramAnnotateShadeColor: readDiagramAnnotateShadeColor(),
      diagramAnnotatePushShape: readDiagramAnnotatePushShape(),
      diagramAnnotateCircleMode: circleDrawingMode(readString(DIAGRAM_ANNOTATE_CIRCLE_MODE_KEY)),
      diagramAnnotateLineMode: diagramLineMode(readString(DIAGRAM_ANNOTATE_LINE_MODE_KEY)),
      diagramReferencesMarks: normalizePaperExportMarks(
        readJson<unknown>(DIAGRAM_REFERENCES_MARKS_KEY, null)
      ),
      diagramFoldMergePrecreases: readBoolean(DIAGRAM_FOLD_MERGE_PRECREASES_KEY, true),
      diagramAutoFoldLines: readOptionalBoolean(DIAGRAM_AUTO_FOLD_LINES_KEY),
      diagramAutoFoldLinesPutOff: false,
      openSettings: (tab) => set({ isSettingsOpen: true, settingsInitialTab: tab ?? null }),
      closeSettings: () => set({ isSettingsOpen: false, settingsInitialTab: null }),
      setBpTreeLayer: (layer, visible) =>
        set((state) => ({
          bpTreeLayers: setBpTreeLayerVisibility(state.bpTreeLayers, layer, visible),
        })),
      setBpPackingLayer: (layer, visible) =>
        set((state) => ({
          bpPackingLayers: setBpPackingLayerVisibility(state.bpPackingLayers, layer, visible),
        })),
      setShowWelcomeOnStartup: (value) => {
        writeBoolean(SHOW_WELCOME_ON_STARTUP_KEY, value);
        set({ showWelcomeOnStartup: value });
      },
      setFoldWarningEnabled: (value) => {
        writeBoolean(FOLD_WARNING_KEY, value);
        set({ foldWarningEnabled: value });
      },
      setAnalyticsEnabled: (value) => {
        writeBoolean(ANALYTICS_ENABLED_KEY, value);
        set({ analyticsEnabled: value });
      },
      setCpDetectSuggestions: (value) => {
        writeBoolean(CP_DETECT_SUGGESTIONS_KEY, value);
        set({ cpDetectSuggestions: value });
      },
      setCpWheelGesture: (value) => {
        writeString(CP_WHEEL_GESTURE_KEY, value);
        set({ cpWheelGesture: value });
        // Hand-placed for the same reason as the snap radius below: no
        // chokepoint sees a preference change. Two enum members, and the
        // question is the one moving this default raised — whether trackpad
        // users go looking for the switch back.
        track(ANALYTICS_EVENTS.cpWheelGestureChanged, { wheel_gesture: value });
      },
      setCpSnapRadius: (value) => {
        const radius = resolveCpSnapRadius(value, hasCoarsePointer());
        writeNumber(CP_SNAP_RADIUS_KEY, radius);
        set({ cpSnapRadius: radius });
        // Hand-placed because no chokepoint sees a preference change. Bucketed
        // because the raw number is a continuous per-user value; the bucket is
        // the whole question anyway — tighter than the default, or wider.
        track(ANALYTICS_EVENTS.cpSnapRadiusChanged, {
          snap_radius: bucketCount(radius, CP_SNAP_RADIUS_BUCKETS),
        });
      },
      setCpAuxLineWidth: (value) => {
        const width = clampOristudioCpFineLineWidth(value);
        writeNumber(CP_AUX_LINE_WIDTH_KEY, width);
        set({ cpAuxLineWidth: width });
        // Hand-placed like the snap radius: no chokepoint sees a preference
        // change. Bucketed, as the export's line width is.
        track(ANALYTICS_EVENTS.cpAuxLineWidthChanged, {
          aux_line_width: creasePatternLineWidthBucket(width),
        });
      },
      setCpAuxLinesVisible: (value) => {
        writeBoolean(CP_AUX_LINES_VISIBLE_KEY, value);
        set({ cpAuxLinesVisible: value });
        track(ANALYTICS_EVENTS.cpAuxLinesVisibilityChanged, { visible: value ? 'on' : 'off' });
      },
      setReferencesAutoPlayFolds: (value) => {
        writeBoolean(REFERENCES_AUTO_PLAY_FOLDS_KEY, value);
        set({ referencesAutoPlayFolds: value });
        // Hand-placed like the two above: no chokepoint sees a preference
        // change, and on/off is the whole question.
        track(ANALYTICS_EVENTS.referencesFoldAutoplayChanged, { enabled: value ? 'on' : 'off' });
      },
      setDiagramAnnotateSnap: (value) => {
        if (get().diagramAnnotateSnap === value) return;
        writeBoolean(DIAGRAM_ANNOTATE_SNAP_KEY, value);
        set({ diagramAnnotateSnap: value });
        // Hand-placed like the ones above: no chokepoint sees a preference
        // change. Whether anyone turns snapping off, and back.
        track(ANALYTICS_EVENTS.diagramAnnotateSnapChanged, { enabled: value ? 'on' : 'off' });
      },
      setDiagramAnnotateLineType: (value) => {
        if (get().diagramAnnotateLineType === value) return;
        writeString(DIAGRAM_ANNOTATE_LINE_TYPE_KEY, value);
        // No event: the type is part of choosing a tool, which is not counted;
        // the lines drawn in each type are (`diagram annotation added`).
        set({ diagramAnnotateLineType: value });
      },
      setDiagramAnnotateLineColor: (value) => {
        if (
          get().diagramAnnotateLineColor === value ||
          (value !== null && !isAnnotationColor(value))
        )
          return;
        if (value === null) removeKey(DIAGRAM_ANNOTATE_LINE_COLOR_KEY);
        else writeString(DIAGRAM_ANNOTATE_LINE_COLOR_KEY, value);
        // No event, as for the type: the lines drawn in each colour are
        // counted (`diagram annotation added`'s `color`).
        set({ diagramAnnotateLineColor: value });
      },
      setDiagramAnnotateTextStyle: (value) => {
        // Each option read as a stored one is: a colour or a size that is not one is never taken.
        const next = readTextStyle({ ...get().diagramAnnotateTextStyle, ...value });
        if (sameTextStyle(next, get().diagramAnnotateTextStyle)) return;
        if (sameTextStyle(next, PLAIN_TEXT_STYLE)) removeKey(DIAGRAM_ANNOTATE_TEXT_STYLE_KEY);
        else writeJson(DIAGRAM_ANNOTATE_TEXT_STYLE_KEY, next);
        // No event, as for the line's colour: the labels set in each style are
        // counted (`diagram annotation added`'s `color`, `bold`, `halo`, `size`).
        set({ diagramAnnotateTextStyle: next });
      },
      setDiagramAnnotateCircleMode: (value) => {
        const mode = circleDrawingMode(value);
        if (get().diagramAnnotateCircleMode === mode) return;
        writeString(DIAGRAM_ANNOTATE_CIRCLE_MODE_KEY, mode);
        set({ diagramAnnotateCircleMode: mode });
        track(ANALYTICS_EVENTS.diagramCircleDrawingModeChanged, { mode });
      },
      setDiagramAnnotateLineMode: (value) => {
        const mode = diagramLineMode(value);
        if (get().diagramAnnotateLineMode === mode) return;
        if (mode === 'free') removeKey(DIAGRAM_ANNOTATE_LINE_MODE_KEY);
        else writeString(DIAGRAM_ANNOTATE_LINE_MODE_KEY, mode);
        set({ diagramAnnotateLineMode: mode });
        track(ANALYTICS_EVENTS.diagramLineModeChanged, { mode: lineModeName(mode) });
      },
      setDiagramAnnotateStarFill: (value) => {
        if (get().diagramAnnotateStarFill === value || !isStarFill(value)) return;
        if (value === 'black') removeKey(DIAGRAM_ANNOTATE_STAR_FILL_KEY);
        else writeString(DIAGRAM_ANNOTATE_STAR_FILL_KEY, value);
        // No event, as for the line's type: the stars laid in each fill are
        // counted (`diagram annotation added`'s `fill`).
        set({ diagramAnnotateStarFill: value });
      },
      setDiagramAnnotatePushShape: (value) => {
        if (get().diagramAnnotatePushShape === value || !isPushShape(value)) return;
        if (value === 'fishtail') removeKey(DIAGRAM_ANNOTATE_PUSH_SHAPE_KEY);
        else writeString(DIAGRAM_ANNOTATE_PUSH_SHAPE_KEY, value);
        // No event, as for the star's fill: the pushes laid in each shape are
        // counted (`diagram annotation added`'s `shape`).
        set({ diagramAnnotatePushShape: value });
      },
      setDiagramAnnotateShadeColor: (value) => {
        if (
          get().diagramAnnotateShadeColor === value ||
          (value !== null && !isAnnotationColor(value))
        )
          return;
        if (value === null) removeKey(DIAGRAM_ANNOTATE_SHADE_COLOR_KEY);
        else writeString(DIAGRAM_ANNOTATE_SHADE_COLOR_KEY, value);
        // No event, as for the line's colour: the shades laid in each are
        // counted (`diagram annotation added`'s `color`, `auto` or `custom`).
        set({ diagramAnnotateShadeColor: value });
      },
      setDiagramReferencesMarks: (value) => {
        const next = normalizePaperExportMarks(value);
        const was = get().diagramReferencesMarks;
        if (next.letters === was.letters && next.highlights === was.highlights) return;
        if (
          next.letters === DEFAULT_PAPER_EXPORT_MARKS.letters &&
          next.highlights === DEFAULT_PAPER_EXPORT_MARKS.highlights
        ) {
          removeKey(DIAGRAM_REFERENCES_MARKS_KEY);
        } else writeJson(DIAGRAM_REFERENCES_MARKS_KEY, next);
        // No event: what is pulled under it is counted (`diagram steps pulled from references`' `letters` and `reference_lines`).
        set({ diagramReferencesMarks: next });
      },
      setDiagramFoldMergePrecreases: (value) => {
        if (get().diagramFoldMergePrecreases === value) return;
        // Absent means on: only the choice away from it is kept.
        if (value) removeKey(DIAGRAM_FOLD_MERGE_PRECREASES_KEY);
        else writeBoolean(DIAGRAM_FOLD_MERGE_PRECREASES_KEY, value);
        // No event: each pull says whether it merged (`fold step sent to diagram`'s `merge_precreases`).
        set({ diagramFoldMergePrecreases: value });
      },
      setDiagramAutoFoldLines: (value) => {
        if (get().diagramAutoFoldLines === value) return;
        writeOptionalBoolean(DIAGRAM_AUTO_FOLD_LINES_KEY, value);
        // No event here: the question and the Settings switch each send their own.
        set({ diagramAutoFoldLines: value });
      },
      putOffDiagramAutoFoldLines: () => set({ diagramAutoFoldLinesPutOff: true }),
      setReferencesShowAuxCreases: (value) => {
        if (get().referencesShowAuxCreases === value) return;
        writeOptionalBoolean(REFERENCES_SHOW_AUX_CREASES_KEY, value);
        set({ referencesShowAuxCreases: value });
        // Hand-placed like the one above. `style` is a reset: whether readers
        // who set it come back to the style's own answer.
        track(ANALYTICS_EVENTS.referencesAuxCreasesChanged, {
          shown: value === null ? 'style' : value ? 'on' : 'off',
        });
      },
      setPaperStyleField: (slot, field, value) => {
        const current = get().paperStyle;
        const next = withSlotEdit(
          current,
          slot,
          withPaperStyleField(slotStyle(current, slot), field, value)
        );
        persistPaperStyle(next);
        set({ paperStyle: next });
      },
      setPaperStyleFields: (slot, fields) => {
        const current = get().paperStyle;
        const next = withSlotEdit(
          current,
          slot,
          effectivePaperStyle(slotStyle(current, slot), fields)
        );
        persistPaperStyle(next);
        set({ paperStyle: next });
      },
      applyPaperPreset: (slot, preset) => {
        const current = get().paperStyle;
        const next = withAppliedPreset(
          withSlotStyle(current, slot, preset.style),
          slot,
          paperPresetKey(preset)
        );
        persistPaperStyle(next);
        set({ paperStyle: next });
      },
      setExportPaperStyleFollowsDisplay: (follows) => {
        const current = get().paperStyle;
        if (follows === (current.export === null)) return;
        const next: PaperStyleSettings = {
          ...current,
          export: follows ? null : current.display,
          // Detaching copies display, preset and all; following again leaves
          // the export slot showing nobody's preset, because it shows display's.
          appliedPreset: {
            ...current.appliedPreset,
            export: follows ? null : current.appliedPreset.display,
          },
        };
        persistPaperStyle(next);
        set({ paperStyle: next });
      },
      savePaperPreset: (name, slot = 'display') => {
        const current = get().paperStyle;
        // The one validator: the same trim and length cap a file's name gets.
        const preset = normalizePaperStylePreset({
          version: 1,
          name,
          style: slotStyle(current, slot),
        });
        if (!preset) return false;
        // The slot is now showing the preset it was just saved as, and is by
        // construction unmodified against it.
        const next = withAppliedPreset(
          { ...current, presets: withPreset(current.presets, preset) },
          slot,
          paperPresetKey(preset)
        );
        persistPaperStyle(next);
        set({ paperStyle: next });
        return true;
      },
      removePaperPreset: (name) => {
        const current = get().paperStyle;
        if (!current.presets.some((preset) => preset.name === name)) return;
        // A slot that was showing it is showing nobody's preset now; the style
        // it is holding does not change.
        const gone = userPaperPresetKey(name);
        const next: PaperStyleSettings = {
          ...current,
          presets: current.presets.filter((preset) => preset.name !== name),
          appliedPreset: {
            display: current.appliedPreset.display === gone ? null : current.appliedPreset.display,
            export: current.appliedPreset.export === gone ? null : current.appliedPreset.export,
          },
        };
        persistPaperStyle(next);
        set({ paperStyle: next });
      },
      importPaperPreset: (json) => {
        const result = parsePaperStylePreset(json);
        if (result.ok) {
          const current = get().paperStyle;
          const next = { ...current, presets: withPreset(current.presets, result.preset) };
          persistPaperStyle(next);
          set({ paperStyle: next });
        }
        return result;
      },
      rememberPaperExportOptions: (kind, options) => {
        // Through the normaliser, so a density past the range or a sheet size
        // below the minimum is held to it before it is stored.
        const next = { ...get().paperExport, [kind]: normalizePaperExportSettings(options, kind) };
        writeJson(PAPER_EXPORT_KEY, persistedPaperExport(next));
        set({ paperExport: next });
      },
      rememberCreasePatternFoldedFigure: ({ style, spread }) => {
        // `{ style }` alone with no spread: the bytes every build before it wrote.
        writeJson(
          CP_FOLDED_FIGURE_KEY,
          spread ? { style, spread: writeLayerSpread(spread) } : { style }
        );
        set({ creasePatternFoldedFigureStyle: style, creasePatternFoldedFigureSpread: spread });
      },
      rememberDiagramExport: (settings) => {
        const next = normalizeDiagramExportSettings(settings);
        writeJson(DIAGRAM_EXPORT_KEY, next);
        set({ diagramExport: next });
      },
      rememberFoldVideoExport: (source, settings) => {
        const next = normalizeFoldVideoSettings(settings, source);
        writeJson(FOLD_VIDEO_EXPORT_KEYS[source], next);
        set({ foldVideoExport: { ...get().foldVideoExport, [source]: next } });
        // One of the kinds of file the Diagram exports, whose window opens on the last.
        const { diagramExport, rememberDiagramExport } = get();
        if (source === 'diagram') rememberDiagramExport({ ...diagramExport, kind: 'video' });
      },
    }),
    { name: 'SettingsStore' }
  )
);

// An unset radius follows the pointer, not just the pointer at boot: attaching an
// iPad's Magic Keyboard flips the primary pointer to `fine` in a live tab, and
// detaching it flips back. Once the key is written this stops mattering —
// `readCpSnapRadius` returns the stored number on either pointer — so the
// subscription only ever moves a default. It lasts as long as the store, which is
// the session, so nothing unsubscribes it.
subscribeCoarsePointer(() => {
  useSettingsStore.setState({ cpSnapRadius: readCpSnapRadius() });
});
