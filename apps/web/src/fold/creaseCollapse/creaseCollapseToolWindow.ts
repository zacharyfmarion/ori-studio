/**
 * Collapse's window (`implementation-plans/fold-collapse-existing-creases.md`,
 * `implementation-plans/fold-collapse-new-creases.md`, "The window"), as the
 * plain descriptor the one Fold window renderer draws
 * (`components/fold/FoldToolWindow`).
 *
 * - **The instructions** say what to click: a crease to set, or where a new
 *   one starts and ends. Snap to points, Fold's own switch, shows above the
 *   rows while new creases are drawn.
 * - **The rows**: Crease — set the creases the paper has, or draw new ones;
 *   Set to — Valley, Mountain or Auxiliary, each by the mark the rest of Fold
 *   draws it with; Fold angle — how far a click folds the crease it sets,
 *   Fold's own row (`collapseAngleControl`,
 *   `implementation-plans/fold-collapse-fold-angles.md`, D1, D2), disabled
 *   in its place with Auxiliary in hand; and Crease through all layers.
 * - **What is set** is said in words, never by an icon: how many creases,
 *   then where it stands — landing, flat with how many layer orders or in 3D
 *   (D11), or why it does not fold, or why the last line drawn added
 *   nothing. That line is always there, empty or not. Vertices that do not
 *   fold are counted, and the shapes the panes mark them with stand beside
 *   the words as their legend
 *   (`implementation-plans/fold-collapse-foldability-markers.md`, D5). One
 *   vertex that does not fold in 3D is said in Edit's own sentence for it.
 * - **The footer**: the Hold still pin, the Layer order dialog's own
 *   (`implementation-plans/fold-collapse-hold-still.md`), offered once the
 *   creases set fold: pressed, the next click on either pane picks the paper
 *   that stays where the step on screen has it, and the instructions say so;
 *   Edit layer order…, by the layer order's mark beside it
 *   (`implementation-plans/fold-keep-still-layers.md`): it opens the Layer
 *   order dialog on the order on screen, whose Apply adds the step, and is
 *   greyed while there is no other order to choose; Cancel lets go of every
 *   crease set; Collapse adds the step, through the layer order chooser when
 *   it has several to page: those that keep the layers that did not move, or
 *   all of them when none does.
 *
 * The window is pinned by its bottom edge, so whatever changes between the
 * two modes — the instructions, Snap to points — sits above the Crease row,
 * and nothing below it moves when the mode does.
 *
 * React-free and store-free.
 */
import type { TFunction } from 'i18next';
import { foldabilityEntryMessage } from '../../cp-workspace/diagnostics/foldabilityMessages';
import { cpDiagnosticMarkerStyle } from '../../cp-workspace/diagnostics/geometry';
import type { FoldCollapseTo } from '../document/foldSequenceDocument';
import type { FoldCollapseFinding } from '../engine/foldEngineIoWire';
import { collapseAngleControl, type FoldAngleControl } from '../tools/foldAngleWindow';
import {
  foldToolDescription,
  foldToolLabel,
  freeEnd,
  lineModeLabel,
} from '../tools/foldToolCatalog';
import {
  settingsMeta,
  type FoldToolHost,
  type FoldToolWindowModel,
  type FoldToolWindowVerbs,
  type FoldToolWindowView,
} from '../tools/foldToolWindow';
import type { FoldCollapseMode } from './creaseCollapseHistory';
import type { FoldCollapseLineRefusal } from './creaseCollapseNewCrease';
import type {
  FoldCollapseConstrainFailure,
  FoldCollapseConstraints,
} from './useFoldCreaseCollapseConstraints';

/** Where a Collapse stands: nothing set, being worked out, landed, refused, or failed (the worker, not the paper). */
export type FoldCreaseCollapseStatus = 'empty' | 'working' | 'landed' | 'refused' | 'failed';

/**
 * Why the creases set do not fold, as the window words it: the letters at a
 * vertex; a crease the paper has, or a new one, ending inside the paper; no
 * layer order; and two that a well-formed request never has — a new crease
 * along a line the paper has, or two new creases on one another.
 *
 * Folded short of flat, as Edit's 3D gate refuses them
 * (`implementation-plans/fold-collapse-fold-angles.md`, D9, D10): the
 * creases at a vertex do not close up at their angles (`closure`); the
 * paper passes through itself (`crossing`); they make no other shape paper
 * can take, a loop of faces that does not meet or a cut (`shape`); or no
 * layer order was found for them in 3D (`order-3d`), or not in the time a
 * Collapse is given (`order-3d-slow`).
 */
export type FoldCreaseCollapseProblem =
  | 'vertex'
  | 'ends'
  | 'new-ends'
  | 'order'
  | 'on-line'
  | 'twice'
  | 'closure'
  | 'crossing'
  | 'shape'
  | 'order-3d'
  | 'order-3d-slow'
  | 'other';

/** What Collapse's window is drawn from, beside every tool's view. */
export interface FoldCreaseCollapseWindowView {
  /** The mode the clicks are in: New on paper with no crease of its own, whatever was chosen. */
  mode: FoldCollapseMode;
  /** The paper on screen has creases of its own: Existing is offered only then. */
  creased: boolean;
  to: FoldCollapseTo;
  /** The angle in hand, in degrees: 180 folds flat. */
  angle: number;
  throughAll: boolean;
  /** How many creases are set: those of the paper's set, and the new lines drawn. */
  creases: number;
  /** A new line's start is placed: the next click places its end. */
  starting: boolean;
  status: FoldCreaseCollapseStatus;
  /** Why it does not fold, while refused. */
  problem: FoldCreaseCollapseProblem | null;
  /** The vertices the panes mark where it does not fold, as Edit's foldability check marks them. */
  findings: readonly FoldCollapseFinding[];
  /** Why the last line drawn added nothing, until the next click, line or setting. */
  refusedLine: FoldCollapseLineRefusal | null;
  /** How many layer orders it lists, once landed: those that keep the layers that did not move, or every order when none does. */
  orders: number | null;
  /** Edit layer order…, while there is another order than the one on screen; null, or absent, greys its button in its place. */
  layerOrder?: FoldCollapseConstraints | null;
  /** It lands in 3D, a crease set short of flat: one order, nothing to count (D11). */
  spatial: boolean;
  /** The Hold still pin is pressed: the next click picks the paper that holds still. */
  pinning: boolean;
}

export interface FoldCreaseCollapseWindowVerbs {
  setMode: (mode: FoldCollapseMode) => void;
  setTo: (to: FoldCollapseTo) => void;
  /** The angle in hand, which the tools round as a step stores it. */
  setAngle: (angle: number) => void;
  setThroughAll: (throughAll: boolean) => void;
  /** Press the Hold still pin, or let it go. */
  setPinning: (pinning: boolean) => void;
}

/** Collapse's own rows and the reserved status line (`FoldCreaseCollapseControls`). */
export interface FoldCreaseCollapseControls {
  mode: {
    label: string;
    value: FoldCollapseMode;
    options: readonly {
      value: FoldCollapseMode;
      label: string;
      tooltip: string;
      /** This option alone refuses a choice; its tooltip says why. */
      disabled: boolean;
    }[];
    disabled: boolean;
    set: (mode: FoldCollapseMode) => void;
  };
  letter: {
    label: string;
    value: FoldCollapseTo;
    options: readonly { value: FoldCollapseTo; label: string }[];
    disabled: boolean;
    set: (to: FoldCollapseTo) => void;
  };
  /** The Fold angle a click sets a crease to: Fold's own row, without the reach. */
  angle: FoldAngleControl;
  throughAll: {
    label: string;
    checked: boolean;
    disabled: boolean;
    set: (throughAll: boolean) => void;
  };
  /** How many creases are set, in words. */
  count: string;
  /** Where it stands, in words; null leaves the line empty, its room kept. */
  status: string | null;
  /**
   * Beside a status that counts the vertices marked, the shapes they are
   * marked with: one finding of each shape and tone, in the order they first
   * appear (`CpDiagnosticGlyph`, titled with Edit's legend). Empty otherwise.
   */
  glyphs: readonly FoldCollapseFinding[];
  /** The status is why it does not fold, why a line added nothing, or why Edit layer order… did not work. */
  refused: boolean;
}

/** Each letter by its own name: Auxiliary for a flat line, as Edit names it. */
export function collapseToLabel(t: TFunction, to: FoldCollapseTo): string {
  switch (to) {
    case 'valley':
      return t('tools:fold.collapse.valley', 'Valley');
    case 'mountain':
      return t('tools:fold.collapse.mountain', 'Mountain');
    case 'open':
      return t('tools:fold.collapse.auxiliary', 'Auxiliary');
  }
}

/** Why a line drawn added nothing (`collapseLineOnFolded`, `collapseLineOnCreasePattern`). */
function refusedLineWords(t: TFunction, refused: FoldCollapseLineRefusal): string {
  switch (refused) {
    case 'folds-onto-itself':
      return t(
        'tools:fold.collapse.foldsOntoItself',
        'This line folds onto itself. Draw it on one side of the fold, or turn off Crease through all layers.'
      );
    case 'creases-nothing':
      return t('tools:fold.collapse.creasesNothing', 'This line crosses no paper it can crease.');
  }
}

/**
 * One finding of each shape and tone the panes mark, in the order they first
 * appear: the legend beside the counted status. A finding drawn with no shape
 * has no place in it.
 */
function legendOf(findings: readonly FoldCollapseFinding[]): FoldCollapseFinding[] {
  const seen = new Set<string>();
  return findings.filter((finding) => {
    const { shape, tone } = cpDiagnosticMarkerStyle(finding);
    const key = `${shape} ${tone}`;
    if (shape === 'none' || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Why the creases set do not close up in 3D at the vertices marked (D9).
 * One vertex is said in Edit's own sentence for it, as Edit's check lists it,
 * but a rigid one: Edit says every crease there must lie flat, where a fold
 * that ends at it alone, or meets two folds already flat, folds all the way
 * or not at all. Several are counted, beside the shapes they are marked with.
 */
function notClosedWords(t: TFunction, findings: readonly FoldCollapseFinding[]): string {
  const only = findings.length === 1 ? findings[0]! : null;
  if (only?.rule === 'Rigid')
    return t('tools:fold.collapse.rigid', 'The creases at the marked point can’t fold part way.');
  const edits = only ? foldabilityEntryMessage(t, only) : null;
  // Edit's sentences end with no stop, as a list row's; the window's end with one.
  if (edits) return t('tools:fold.collapse.marked', '{{sentence}}.', { sentence: edits });
  return t('tools:fold.collapse.notAtAngles', {
    count: Math.max(1, findings.length),
    defaultValue_one: 'The creases at the marked point don’t fold to these angles.',
    defaultValue_other: 'The creases at the {{count}} marked points don’t fold to these angles.',
  });
}

function refusedWords(t: TFunction, collapse: FoldCreaseCollapseWindowView): string {
  switch (collapse.problem) {
    case 'vertex':
      return t('tools:fold.collapse.notFlatAt', {
        count: Math.max(1, collapse.findings.length),
        defaultValue_one: 'The creases at the marked point can’t fold flat with these letters.',
        defaultValue_other:
          'The creases at the {{count}} marked points can’t fold flat with these letters.',
      });
    case 'closure':
      return notClosedWords(t, collapse.findings);
    case 'crossing':
      return t('tools:fold.collapse.crossing', 'At these angles the paper passes through itself.');
    case 'shape':
      return t(
        'tools:fold.collapse.shape3d',
        'At these angles the creases don’t make a shape paper can take.'
      );
    case 'order-3d':
      return t(
        'tools:fold.collapse.noOrder3d',
        'No way was found to stack the layers at these angles.'
      );
    case 'order-3d-slow':
      return t(
        'tools:fold.collapse.noOrder3dSlow',
        'Working out how the layers stack at these angles took too long.'
      );
    case 'ends':
      return t('tools:fold.collapse.endsHere', 'A crease ends inside the paper here.');
    case 'new-ends':
      return t('tools:fold.collapse.newEndsHere', 'A new crease ends inside the paper here.');
    case 'order':
      return t('tools:fold.collapse.noOrder', 'No layer order fits these letters.');
    case 'on-line':
      return t(
        'tools:fold.collapse.onLine',
        'A new crease this Collapse adds runs along a crease or the paper’s edge.'
      );
    case 'twice':
      return t('tools:fold.collapse.twice', 'Two new creases overlap here.');
    default:
      return t('tools:fold.collapse.cannot', 'These creases can’t collapse as set.');
  }
}

/** Why a press of Edit layer order… did not work, in Adjust order's words for the same. */
function layerOrderFailedWords(t: TFunction, failed: FoldCollapseConstrainFailure): string {
  switch (failed) {
    case 'open':
      return t(
        'tools:fold.adjustOrder.unreadable',
        'The Layer order dialog can’t read this step’s layers.'
      );
    case 'apply':
      return t(
        'tools:fold.adjustOrder.failed',
        'That order could not be added as a step. Open the dialog and try again.'
      );
  }
}

function statusLine(t: TFunction, view: FoldCreaseCollapseWindowView): string | null {
  switch (view.status) {
    case 'empty':
      return null;
    case 'working':
      return t('tools:fold.collapse.working', 'Working out the fold…');
    case 'failed':
      return t(
        'tools:fold.collapse.failed',
        'The fold could not be worked out. Change a crease to try again.'
      );
    case 'landed':
      // In 3D there is one order, and nothing to count (D11).
      if (view.spatial) return t('tools:fold.collapse.folds3d', 'Folds in 3D.');
      return view.orders !== null && view.orders > 1
        ? t('tools:fold.collapse.orders', {
            count: view.orders,
            defaultValue_one: 'Folds flat.',
            defaultValue_other: 'Folds flat, {{count}} layer orders.',
          })
        : t('tools:fold.collapse.folds', 'Folds flat.');
    case 'refused':
      return refusedWords(t, view);
  }
}

/** What to click, in each mode: a crease to set, or a new line's two ends. */
function steps(t: TFunction, collapse: FoldCreaseCollapseWindowView, coarse: boolean): string[] {
  if (collapse.mode === 'existing')
    return [t('tools:fold.collapse.click', 'Click a crease to set it to the letter below.')];
  return [
    coarse
      ? t('tools:fold.collapse.startTouch', 'Tap where the new crease starts.')
      : t('tools:fold.collapse.start', 'Click where the new crease starts.'),
    freeEnd(t, coarse),
  ];
}

/** The Hold still pin's name and its tip, the Layer order dialog's own: one concept, one name. */
const holdPin = (t: TFunction) => t('dialogs:layerOrder.hold.pin', 'Hold still');
const holdTip = (t: TFunction) => t('dialogs:layerOrder.hold.tip', 'Pick the face that stays put');

const NOTHING = () => {};

/** Collapse's window (see the module docs). */
export function creaseCollapseToolWindow(
  t: TFunction,
  view: FoldToolWindowView,
  collapse: FoldCreaseCollapseWindowView,
  verbs: FoldToolWindowVerbs,
  host: FoldToolHost
): FoldToolWindowModel {
  const readOnly = view.readOnly !== null;
  const drawing = collapse.mode === 'new';
  const own = verbs.creaseCollapse;
  const layerOrder = collapse.layerOrder ?? null;
  const layerOrderFailed = layerOrder?.failed ?? null;
  const controls: FoldCreaseCollapseControls = {
    mode: {
      label: t('tools:fold.collapse.mode', 'Crease'),
      value: collapse.mode,
      options: [
        {
          value: 'existing',
          label: t('tools:fold.collapse.existing', 'Existing'),
          // Not offered on paper with no crease to set, such as the flat sheet.
          tooltip: collapse.creased
            ? lineModeLabel(t, 'crease')
            : t('tools:fold.collapse.existingNone', 'The paper has no creases yet.'),
          disabled: !collapse.creased,
        },
        {
          value: 'new',
          label: t('tools:fold.collapse.new', 'New'),
          tooltip: t('tools:fold.collapse.newTip', 'New crease'),
          disabled: false,
        },
      ],
      disabled: readOnly,
      set: own?.setMode ?? (() => {}),
    },
    letter: {
      label: t('tools:fold.collapse.letter', 'Set to'),
      value: collapse.to,
      options: (['valley', 'mountain', 'open'] as const).map((value) => ({
        value,
        label: collapseToLabel(t, value),
      })),
      disabled: readOnly,
      set: own?.setTo ?? (() => {}),
    },
    // Auxiliary folds nothing: the row stays where it is, disabled (D2).
    angle: collapseAngleControl(
      t,
      collapse.angle,
      { ...(own ? { setAngle: own.setAngle } : {}), commit: verbs.commit },
      readOnly || collapse.to === 'open'
    ),
    throughAll: {
      label: t('tools:fold.collapse.throughAllLayers', 'Crease through all layers'),
      checked: collapse.throughAll,
      disabled: readOnly,
      set: own?.setThroughAll ?? (() => {}),
    },
    count: t('tools:fold.collapse.count', {
      count: collapse.creases,
      defaultValue_one: '{{count}} crease set',
      defaultValue_other: '{{count}} creases set',
    }),
    // A line refused is the latest word: it stays until the next click, line or setting.
    status: collapse.refusedLine
      ? refusedLineWords(t, collapse.refusedLine)
      : layerOrderFailed
        ? layerOrderFailedWords(t, layerOrderFailed)
        : statusLine(t, collapse),
    // The vertices counted, beside the shapes they are marked with (plan D5), flat or in 3D.
    glyphs:
      !collapse.refusedLine &&
      collapse.status === 'refused' &&
      (collapse.problem === 'vertex' || collapse.problem === 'closure')
        ? legendOf(collapse.findings)
        : [],
    refused:
      collapse.refusedLine !== null || layerOrderFailed !== null || collapse.status === 'refused',
  };
  // On touch the Free point latch is on screen, and no key is named.
  const notes = host.coarse
    ? []
    : [
        ...(drawing
          ? [
              t('tools:fold.collapse.anywhere', 'Hold {{modifier}} to put an end anywhere.', {
                modifier: host.alt,
              }),
            ]
          : []),
        t('tools:fold.collapse.enter', 'Enter collapses; Esc lets go of the creases set.'),
      ];
  // With the Hold still pin pressed, the step in hand is its pick, after the clicks that set the creases.
  const clicks = steps(t, collapse, host.coarse);
  const clicked = drawing ? (collapse.starting ? 1 : 0) : collapse.creases > 0 ? 1 : 0;
  return {
    phase: collapse.creases > 0 ? 'preview' : 'locate',
    title: foldToolLabel(t, 'collapse'),
    // Crease, Set to, Fold angle, Crease through all layers; and Snap to points while drawing.
    meta: settingsMeta(t, drawing ? 5 : 4),
    instructions: {
      heading: t('tools:fold.window.instructions', 'Instructions'),
      intro: foldToolDescription(t, 'collapse'),
      items: collapse.pinning ? [...clicks, holdTip(t)] : clicks,
      current: collapse.pinning ? clicks.length : clicked,
      notes,
    },
    lineMode: null,
    kind: null,
    movingSide: null,
    layers: null,
    refusal: null,
    divide: null,
    creaseCollapse: controls,
    footer: {
      // Always in the row, Cancel and Collapse beside it: offered once the creases set fold.
      lead: {
        icon: 'pin',
        label: holdPin(t),
        pressed: collapse.pinning,
        disabled: readOnly || collapse.status !== 'landed',
        set: own?.setPinning ?? (() => {}),
      },
      // Beside it, always too: offered while there is another order to choose.
      layerOrder: {
        label: t('tools:fold.adjustOrder.open', 'Edit layer order…'),
        disabled: readOnly || collapse.status !== 'landed' || !layerOrder?.ready || layerOrder.busy,
        open: layerOrder?.open ?? NOTHING,
        ...(layerOrder ? { prefetch: layerOrder.prefetch } : {}),
      },
      cancel: {
        label: t('tools:fold.window.cancel', 'Cancel'),
        shortcut: 'viewport.cancel',
        disabled: collapse.creases === 0 && !collapse.starting,
        run: verbs.cancel,
      },
      commit: {
        label: foldToolLabel(t, 'collapse'),
        shortcut: 'fold.commit',
        disabled: readOnly || collapse.status !== 'landed',
        run: verbs.commit,
      },
    },
  };
}
