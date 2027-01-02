/**
 * Centralized browser-storage layer. Every persisted preference and piece of UI
 * state goes through here so the app has a single namespace, a single guard for
 * unavailable/throwing storage (SSR, Safari private mode, disabled cookies), and
 * one place that lists every key it uses.
 *
 * Domain stores keep their own semantics on top of these primitives — the layout
 * store scopes keys per workspace/variant and version-gates them; the shortcut
 * store carries a version field inside its value. This module only owns the safe
 * read/write/serialize plumbing they share.
 */

export const STORAGE_NAMESPACE = 'oristudio';

/**
 * Every storage key the app uses, without the namespace prefix. Compose the full
 * key with {@link storageKey}. `layout`/`layoutVersion` are base names the layout
 * store extends with a scope (e.g. `oristudio:layout:design`).
 */
export const STORAGE_KEYS = {
  theme: 'theme',
  shortcuts: 'shortcuts',
  locale: 'locale',
  showWelcomeOnStartup: 'show-welcome-on-startup',
  foldWarning: 'fold-warning',
  /** What an unmodified scroll does on the crease-pattern canvas: pan or zoom. */
  cpWheelGesture: 'cp-wheel-gesture',
  /** How far the pointer may sit from a snap target, in Oriedita model units. */
  cpSnapRadius: 'cp-snap-radius',
  /**
   * How wide Edit draws its aux lines, in Line width's units; absent while it
   * follows Line width (`resolveOristudioCpAuxLineWidth`).
   */
  cpAuxLineWidth: 'cp-aux-line-width',
  /** Whether Edit's canvas draws its aux lines. */
  cpAuxLinesVisible: 'cp-aux-lines-visible',
  cpToolRailGroups: 'cp-tool-rail-groups',
  /**
   * Which CP tools are starred, in the order the user put them. Absent means
   * "use the shipped defaults" — see `cpToolFavorites`, where that absence is
   * load-bearing rather than merely an empty state.
   */
  cpToolFavorites: 'cp-tool-favorites',
  cpMeasure: 'cp-measure',
  cpToolOptions: 'cp-tool-options',
  cpToolHintCollapsed: 'cp-tool-hint-collapsed',
  bpOptimizer: 'bp-optimizer',
  simulatorSettings: 'simulator-settings',
  /** The simulator tools' options, such as whether a pin box reaches every layer. */
  simulatorToolOptions: 'simulator-tool-options',
  simulatorToolHintCollapsed: 'simulator-tool-hint-collapsed',
  /**
   * The app-wide paper style: display and export slots plus the user's presets.
   * Absent on first read, when it is seeded from `simulatorSettings`, which
   * held the colours before there was a style; see `lib/paperStyleSettings.ts`.
   */
  paperStyle: 'paper-style',
  /**
   * The page every paper export is painted onto — sheet size, margin,
   * background, whether buried faces are kept — and the PNG density. Absent
   * on first read, when its background is seeded from the simulator settings'
   * retired `exportBackground`; see `lib/paperExportSettings.ts`.
   */
  paperExport: 'paper-export',
  /**
   * The style the folded figure beside a crease pattern is drawn in, and its
   * layer spread, `{ style, spread? }`: picked in the crease-pattern export
   * dialog or the share card and remembered for both — apart from the folded
   * figure's own export (X12). No `spread` is none.
   */
  creasePatternFoldedFigure: 'crease-pattern-folded-figure',
  /**
   * What the Diagram's export last wrote: a PDF of the pages or the steps as
   * files, and how; see `diagram/export/diagramExportSettings.ts`.
   */
  diagramExport: 'diagram-export',
  /**
   * How the last video saved from Fold was made, and the last from the
   * Diagram; see `fold/video/foldVideoSettings.ts`.
   */
  foldVideoExport: 'fold-video-export',
  diagramVideoExport: 'diagram-video-export',
  /** Whether the Video tab of the Diagram's export window has been opened, which ends its New badge. Absent, not yet. */
  diagramVideoSeen: 'diagram-video-seen',
  /** The same of its Web page tab. */
  diagramWebPageSeen: 'diagram-web-page-seen',
  /**
   * Whether Annotate snaps a circle, a right angle, a callout's point and a
   * line's ends to the picture's points (an arrow never snaps): the Step
   * pane's switch, for a finger, which has no ⌘ to hold. Absent means on.
   */
  diagramAnnotateSnap: 'diagram-annotate-snap',
  /**
   * The line Annotate's Line tool and Angle Bisector draw: valley, mountain,
   * hidden or solid (`diagram/annotate/lineTypes.ts`). Absent, or anything else,
   * means valley.
   */
  diagramAnnotateLineType: 'diagram-annotate-line-type',
  /**
   * The colour Annotate's next solid line is drawn in (17a): a `#rrggbb`
   * string. Absent, or anything else, means the style's arrow ink.
   */
  diagramAnnotateLineColor: 'diagram-annotate-line-color',
  /**
   * The style Annotate's next label is set in (17b): `{ color, bold, halo,
   * sizePt }` as JSON (`diagram/annotate/textStyle.ts`). Absent, or any
   * option that does not read, is today's plain label's.
   */
  diagramAnnotateTextStyle: 'diagram-annotate-text-style',
  /**
   * The fill Annotate's Star tool lays (Revision 3): `black`, filled, or
   * `white`, an outline. Absent, or anything else, means filled.
   */
  diagramAnnotateStarFill: 'diagram-annotate-star-fill',
  /**
   * The colour Annotate's Shade tool lays: a `#rrggbb` string. Absent, or
   * anything else, means Auto — worked out from the diagram's paper.
   */
  diagramAnnotateShadeColor: 'diagram-annotate-shade-color',
  /**
   * The shape Annotate's Push Arrow tool lays: `straight`, stretched from
   * where the drag starts to where it ends. Absent, or anything else, Lang's
   * fishtail.
   */
  diagramAnnotatePushShape: 'diagram-annotate-push-shape',
  diagramAnnotateCircleMode: 'diagram-annotate-circle-mode',
  /**
   * How the Line tool locates its line: `free`, by its two ends, or by an
   * axiom's picks — `axiom-2`, one point onto another; `axiom-3`, one edge or
   * crease onto another; `axiom-4`, through a point, perpendicular to an edge
   * or crease. Absent, or anything else, a free line.
   */
  diagramAnnotateLineMode: 'diagram-annotate-line-mode',
  /**
   * Which of a References card's marks the Diagram's References browser pulls
   * (17d, its Show menu): `{ letters, highlights }` as JSON, read as export's
   * marks are (`normalizePaperExportMarks`). Absent, both.
   */
  diagramReferencesMarks: 'diagram-references-marks',
  /**
   * Whether a pull from Fold — the Diagram's From Fold… browser, or Fold's
   * Send steps to Diagram — makes a precrease and its mirror image one step
   * (`diagram/fold/foldPrecreaseMerge.ts`). Absent, it does.
   */
  diagramFoldMergePrecreases: 'diagram-fold-merge-precreases',
  /**
   * Whether the Diagram draws each step's fold lines as steps are added
   * (`diagram/foldLines/`), for a diagram that does not say itself. Absent
   * until the author has been asked, or has set it in Settings.
   */
  diagramAutoFoldLines: 'diagram-auto-fold-lines',
  /** Whether Annotate's tool window is collapsed to its header (`ToolHintWindow`). */
  diagramToolHintCollapsed: 'diagram-tool-hint-collapsed',
  /** Whether the Fold workspace's tool window is collapsed to its header (`ToolHintWindow`). */
  foldToolHintCollapsed: 'fold-tool-hint-collapsed',
  /** Which of the Fold rail's groups are open — the Planned folds' among them (`ToolRail`). */
  foldToolRailGroups: 'fold-tool-rail-groups',
  /**
   * Which Fold tools are starred, in the user's order: Edit's `cpToolFavorites`
   * for Fold's tools, under a key of its own. Absent means the shipped defaults
   * (`foldToolFavorites`).
   */
  foldToolFavorites: 'fold-tool-favorites',
  /** Play a step's fold on arriving at its card in the References workspace. */
  referencesAutoPlayFolds: 'references-auto-play-folds',
  /**
   * Whether the References workspace draws the pattern's auxiliary lines;
   * absent while it follows the paper style's own switch.
   */
  referencesShowAuxCreases: 'references-show-aux-creases',
  /** Whether product analytics is enabled (opt-out preference; default true). */
  cpDetectSuggestions: 'cp-detect-suggestions',
  analyticsEnabled: 'analytics-enabled',
  /** Anonymous, locally-generated stable id used to `identify()` in PostHog. */
  analyticsId: 'analytics-id',
  /** This device belongs to someone who works on the app; see `analytics/internalUser.ts`. */
  analyticsInternalUser: 'analytics-internal-user',
  /**
   * How updates are delivered: automatic, notify-only, or off. Tauri has no
   * delta updates, so every release is a full download — someone on metered or
   * hotel wifi needs a way to stop that without turning off the notice too.
   */
  updateDelivery: 'update-delivery',
  /** A version the user asked not to be reminded about. Cleared by a newer one. */
  updateSkippedVersion: 'update-skipped-version',
  /**
   * The highest version ever *offered*. A manifest naming something lower is
   * refused: minisign proves a payload's integrity, not that it is current, so
   * without this an old-but-validly-signed release could be served indefinitely
   * to hold the fleet back from a fix.
   */
  updateHighestSeenVersion: 'update-highest-seen-version',
  layout: 'layout',
  layoutVersion: 'layout-version',
  shareAuthor: 'share-author',
  /**
   * The newest desktop release's version and asset URLs, as last read from the
   * GitHub API. Cached so a returning visitor spends none of GitHub's 60
   * requests an hour, and so a rate-limited or offline load still labels the
   * download button — the links it holds keep working until the next release.
   */
  desktopRelease: 'desktop-release',
  /** When a missing lazy chunk last reloaded the page (`importOrReload`), so it happens once. */
  chunkReload: 'chunk-reload',
} as const;

/** Build a namespaced key: `storageKey('layout', 'design') → 'oristudio:layout:design'`. */
export function storageKey(...parts: string[]): string {
  return [STORAGE_NAMESPACE, ...parts].join(':');
}

/**
 * The `Storage` object, or `null` when it is unavailable — server-side rendering,
 * or a browser that throws on access. Callers fall back to their own defaults
 * when this is `null`, so persistence degrades silently instead of crashing.
 */
function getLocalStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function readString(key: string): string | null {
  const storage = getLocalStorage();
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function writeString(key: string, value: string): void {
  const storage = getLocalStorage();
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore write failures (quota exceeded, restricted context).
  }
}

export function removeKey(key: string): void {
  const storage = getLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore.
  }
}

/** Read and parse a JSON value, returning `fallback` when absent or malformed. */
export function readJson<T>(key: string, fallback: T): T {
  const raw = readString(key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): void {
  writeString(key, JSON.stringify(value));
}

/** Read a boolean, returning `fallback` when the key is absent. */
export function readBoolean(key: string, fallback: boolean): boolean {
  const raw = readString(key);
  if (raw === null) return fallback;
  return raw === 'true';
}

export function writeBoolean(key: string, value: boolean): void {
  writeString(key, value ? 'true' : 'false');
}

/**
 * A boolean that may be unset, as {@link writeOptionalBoolean} stores it:
 * `null` when the key is absent or holds anything but the two words.
 */
export function readOptionalBoolean(key: string): boolean | null {
  const raw = readString(key);
  return raw === 'true' ? true : raw === 'false' ? false : null;
}

/** Store a boolean, or remove the key for `null`. */
export function writeOptionalBoolean(key: string, value: boolean | null): void {
  if (value === null) removeKey(key);
  else writeBoolean(key, value);
}

/**
 * Read a number, returning `fallback` when the key is absent or holds anything
 * that is not a finite number. Range is the caller's business — a preference
 * clamps what it reads, so a hand-edited key degrades instead of escaping its
 * own bounds.
 *
 * The empty-string guard is not redundant: `Number('')` and `Number(' ')` are
 * both `0`, which is a plausible-looking value for most of these keys.
 */
export function readNumber(key: string, fallback: number): number {
  const raw = readString(key);
  if (raw === null || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function writeNumber(key: string, value: number): void {
  writeString(key, String(value));
}
