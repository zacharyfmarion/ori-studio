/**
 * Which tools the Fold rail offers, in which groups (plan D14).
 *
 * One list, read by both surfaces that draw it — the rail's icon grid and the
 * phone's labelled tool sheet — as Edit's `cpRailGroups()` serves both of
 * Edit's. The sheet exists to name what the rail shows, so a sheet that worked
 * out its own list could quietly stop naming some of it. Gating, words and the
 * calls are decided here; each surface only draws.
 *
 * React-free and store-free: it takes a view and bound verbs and returns data.
 */
import type { TFunction } from 'i18next';
import type { TurnKind } from '../../lib/steps/turn';
import { foldNotAtTipHint, foldToolNotAtTipHint } from '../insert/foldInsertWords';
import type { FoldVertexLines } from './vertex/vertexInputs';
import {
  FOLD_LINE_MODES,
  FOLD_LINE_MODE_SHORTCUTS,
  FOLD_MODEL_TURNS,
  FOLD_MODEL_VERB_SHORTCUTS,
  FOLD_SEQUENCE_TOOLS,
  FOLD_SINK_TOOLS,
  FOLD_TOOL_SHORTCUTS,
  FOLD_VERTEX_TOOLS,
  foldModelVerbDescription,
  foldModelVerbLabel,
  foldReadOnlyReason,
  foldToolDescription,
  foldToolLabel,
  foldToolPlacedBlock,
  usesLineMode,
  lineModeDescription,
  lineModeLabel,
  type FoldLineModeId,
  type FoldModelVerbId,
  type FoldReadOnlyReason,
  type FoldRailItemId,
  type FoldShortcutId,
  type FoldToolId,
} from './foldToolCatalog';

/** What the rail shows from: the tool in hand and the line mode chosen. */
export interface FoldToolsView {
  tool: FoldToolId;
  lineMode: FoldLineModeId;
  /**
   * How the vertex fold in hand is constructed: a swivel by its valley and
   * mountain, or a squash about a drawn hinge not yet taken, locates lines
   * with the line modes.
   */
  construction?: Partial<FoldVertexLines>;
  /** Set while nothing on the sequence can change, and why. */
  readOnly: FoldReadOnlyReason | null;
  /** The flat sheet is on screen: there is no step to unfold, or to repeat. */
  atSheet?: boolean;
  /** The step on screen is 3D: the tools that need flat paper are greyed out (D6). */
  placed?: boolean;
  /** A fold that stands is located (`locatesFoldThatStands`): its crease is made already, so Precrease is greyed out. */
  standing?: boolean;
  /**
   * False where the step on screen is not the active path's tip: the verbs
   * whose step can never go in part way are greyed out (`foldToolOnlyAtTip`,
   * D7). At the tip unless it says otherwise.
   */
  atTip?: boolean;
  /**
   * False where Repeat has nothing it could repeat into the path at a step
   * that is not the tip — no precrease comes at or before it
   * (`selectFoldRepeatOffered`, D7): Repeat is greyed out there. Offered
   * unless it says otherwise.
   */
  repeatOffered?: boolean;
  /** The tool in hand rebuilds a saved step in place, from its parent: it stays offered wherever that is. */
  rebuilding?: FoldToolId | null;
}

/** The calls the rail and the tool sheet make; the store binds them. */
export interface FoldRailVerbs {
  selectTool: (id: FoldToolId) => void;
  selectLineMode: (id: FoldLineModeId) => void;
  /** A model verb: add this turn as a step of its own (D6). */
  turn: (turn: TurnKind) => void;
}

export type FoldRailGroupId = 'fold' | 'sink' | 'reference' | 'locate' | 'model' | 'sequence';

/** Taken in hand; a way of locating the line; or done at once. */
export type FoldRailItemKind = 'tool' | 'line-mode' | 'verb';

export interface FoldRailItem {
  id: FoldRailItemId;
  kind: FoldRailItemKind;
  label: string;
  /** What it does, in a line. */
  description: string;
  /** Why it cannot be used now; null while it can. Said in place of the description. */
  reason: string | null;
  /** The key the Fold scope gives it; null for what has none. */
  shortcut: FoldShortcutId | null;
  active: boolean;
  available: boolean;
  select: () => void;
}

export interface FoldRailGroup {
  id: FoldRailGroupId;
  label: string;
  collapsedByDefault: boolean;
  items: readonly FoldRailItem[];
}

const FOLD_GROUP_TOOLS: readonly FoldToolId[] = [
  'valley',
  'mountain',
  'precrease',
  'inside-reverse',
  'crimp',
  'pleat',
  // The vertex folds.
  ...FOLD_VERTEX_TOOLS,
];

function groupLabel(t: TFunction, id: FoldRailGroupId): string {
  switch (id) {
    case 'fold':
      return t('tools:fold.group.fold', 'Fold');
    case 'sink':
      return t('tools:fold.group.sink', 'Sinks');
    case 'reference':
      return t('tools:fold.group.reference', 'Reference points');
    case 'locate':
      return t('tools:fold.group.locate', 'Locate line');
    case 'model':
      return t('tools:fold.group.model', 'Model');
    case 'sequence':
      return t('tools:fold.group.sequence', 'Sequence');
  }
}

/**
 * The rail's groups, in order: the folds; the sinks; Reference points; Locate
 * line; the model — Turn over, done at once, the Rotate tool, Adjust
 * order, which changes the layers' order and nothing else, and Collapse,
 * which folds the model along creases it has; and the sequence —
 * Unfold to step and Repeat, which act on the steps folded so far.
 * Every surface that shows the Fold tools reads this list.
 */
export function foldRailGroups(
  t: TFunction,
  view: FoldToolsView,
  verbs: FoldRailVerbs
): FoldRailGroup[] {
  const locked = view.readOnly === null ? null : foldReadOnlyReason(t, view.readOnly);
  // A tool that needs flat paper, on a 3D state: greyed out, saying why (D6).
  const tool = (id: FoldToolId, reason = locked): FoldRailItem => {
    const why = reason ?? foldToolPlacedBlock(t, id, view.placed === true);
    return {
      id,
      kind: 'tool',
      label: foldToolLabel(t, id),
      description: foldToolDescription(t, id),
      reason: why,
      shortcut: FOLD_TOOL_SHORTCUTS[id] ?? null,
      active: view.tool === id,
      available: why === null,
      select: () => verbs.selectTool(id),
    };
  };
  // The flat sheet has no step to return from, nor one to repeat, nor layers to order.
  const sequenceReason =
    locked ?? (view.atSheet ? t('panels:fold.return.empty', 'Fold a step first.') : null);
  // Anywhere but the path's tip, a step that can never go in part way is not offered (D7):
  // a turn, a tool held for one such step, and Repeat with no precrease to repeat — but the
  // one in hand to rebuild a step in place.
  const awayFromTip = view.atTip === false;
  const notAtTip = awayFromTip ? foldNotAtTipHint(t) : null;
  const atTipOnly = (id: FoldToolId, reason: string | null): string | null =>
    reason ??
    (awayFromTip && view.rebuilding !== id
      ? foldToolNotAtTipHint(t, id, view.repeatOffered ?? true)
      : null);

  const lineMode = (id: FoldLineModeId): FoldRailItem => ({
    id,
    kind: 'line-mode',
    label: lineModeLabel(t, id),
    description: lineModeDescription(t, id),
    reason: locked,
    shortcut: FOLD_LINE_MODE_SHORTCUTS[id],
    // A line mode stays chosen under the Divide line, but is not what the
    // canvas is doing then; a petal fold locates its line H through it.
    active: view.lineMode === id && usesLineMode(view.tool, view.construction),
    available: locked === null,
    select: () => verbs.selectLineMode(id),
  });

  const verb = (id: FoldModelVerbId, reason = locked ?? notAtTip): FoldRailItem => ({
    id,
    kind: 'verb',
    label: foldModelVerbLabel(t, id),
    description: foldModelVerbDescription(t, id),
    reason,
    shortcut: FOLD_MODEL_VERB_SHORTCUTS[id],
    // Done at once and gone: never the thing in hand.
    active: false,
    available: reason === null,
    select: () => verbs.turn(FOLD_MODEL_TURNS[id]),
  });

  // A fold that stands: its crease is made already, as the tool window's own Precrease says.
  const made = view.standing
    ? t('tools:fold.window.creaseMade', 'The crease is made already')
    : null;
  const groups: [FoldRailGroupId, readonly FoldRailItem[]][] = [
    ['fold', FOLD_GROUP_TOOLS.map((id) => tool(id, locked ?? (id === 'precrease' ? made : null)))],
    ['sink', FOLD_SINK_TOOLS.map((id) => tool(id))],
    ['reference', [tool('divide-line')]],
    ['locate', FOLD_LINE_MODES.map(lineMode)],
    // Turn over at once; Rotate a tool, its amount and direction to choose;
    // Adjust order the layers' order alone, chosen in the Layer order dialog;
    // Collapse the whole model along creases it has (the flat sheet has none).
    [
      'model',
      [
        verb('turn-over'),
        tool('rotate', atTipOnly('rotate', locked)),
        tool('adjust-order', atTipOnly('adjust-order', sequenceReason)),
        tool('collapse', atTipOnly('collapse', sequenceReason)),
      ],
    ],
    ['sequence', FOLD_SEQUENCE_TOOLS.map((id) => tool(id, atTipOnly(id, sequenceReason)))],
  ];
  return groups.map(([id, items]) => ({
    id,
    label: groupLabel(t, id),
    collapsedByDefault: false,
    items,
  }));
}

/**
 * A rail item's tooltip: its name, its key when it has one, and what it does
 * or why it cannot — Edit's and Annotate's form.
 */
export function foldRailTooltip(item: FoldRailItem, key: string | undefined): string {
  const name = key ? `${item.label} (${key})` : item.label;
  return `${name} - ${item.reason ?? item.description}`;
}
