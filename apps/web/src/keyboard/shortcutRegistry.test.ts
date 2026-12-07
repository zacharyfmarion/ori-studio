import { describe, expect, it } from 'vitest';
import {
  FOLD_WITH_LAYER_ORDER_SHORTCUT_ID,
  SHORTCUT_DEFINITIONS,
  classifyReservedKey,
  getShortcutRegistryDiagnostics,
  isConditionalShortcutScope,
  keyChordId,
  shortcutMayDecline,
  type ShortcutActionId,
  type ShortcutDefinition,
} from './shortcuts';
import { ORISTUDIO_CP_ACTIONS, cpHiddenActions } from '../lib/oristudioCpActions';
import { cpVariantHostAction } from '../lib/cpToolVariants';

/**
 * Registry invariants for the default keybindings.
 *
 * `buildCpShortcutDefinitions` silently drops a duplicate default chord to
 * `null` (first-come wins), so a remap can quietly un-bind a tool. These tests
 * are the guard: they fail loudly instead.
 */

function boundDefinitions(): ShortcutDefinition[] {
  return SHORTCUT_DEFINITIONS.filter((definition) => definition.defaultChords.length > 0);
}

/**
 * CP actions whose chord is legitimately bound even though the action itself is
 * a hidden stub: `handleCpShortcutAction` intercepts them and drives the real
 * fold path (the Fold toolbar button) instead of selecting them as a tool. That
 * is what makes them safe — the chord still lands on something visible.
 */
const ROUTED_CHORD_EXCEPTIONS = new Set(['cp.action.folding-estimate', 'cp.action.fold']);

/**
 * Edit's own verbs in the crease-pattern executor's `cp.action.` space that
 * are no tool at all, so the catalog has no entry to be `ready`:
 * `handleCpShortcutAction` runs them before looking an id up as a tool. Fold
 * with layer order… (row H5) holds Shift+G this way.
 */
const EDIT_VERB_CHORD_EXCEPTIONS = new Set<string>([FOLD_WITH_LAYER_ORDER_SHORTCUT_ID]);

/**
 * Shipped defaults whose chord the browser takes before the page sees it, so the
 * accelerator is inert on the web build and works on desktop.
 *
 * Listed rather than fixed, and deliberately: `Mod+N` is the conventional chord
 * for New everywhere, it is live in the desktop app, and the menu item is
 * reachable by mouse in both. Moving it would cost every desktop user a standard
 * binding to spare the web build a dead label. What the list buys is that the
 * set cannot grow by accident — a *new* browser-inert default fails the guard
 * above until someone adds it here on purpose.
 */
const WEB_INERT_DEFAULTS = new Set<ShortcutActionId>(['file.new']);

describe('shortcut registry invariants', () => {
  it('has no duplicate default chords within a scope', () => {
    expect(getShortcutRegistryDiagnostics().duplicateDefaultChords).toEqual([]);
  });

  it('binds no chord the desktop app cannot deliver', () => {
    for (const host of ['desktop-macos', 'desktop-windows', 'desktop-other'] as const) {
      const hardReserved = getShortcutRegistryDiagnostics(host).reservedDefaultChords.filter(
        (entry) => entry.classification === 'hard-reserved'
      );
      expect(hardReserved).toEqual([]);
    }
  });

  it('binds exactly the known-inert chords on the web', () => {
    const hardReserved = getShortcutRegistryDiagnostics('web')
      .reservedDefaultChords.filter((entry) => entry.classification === 'hard-reserved')
      .map((entry) => entry.actionId);
    expect(hardReserved).toEqual([...WEB_INERT_DEFAULTS]);
  });

  it('never assigns a default chord to a bare Ctrl combination', () => {
    // Ctrl is the accel on Windows/Linux, so a bare `ctrl` chord would collide
    // there. Everything must go through `primary` instead. Alt is the
    // designated third modifier.
    const bareCtrl = boundDefinitions().filter((definition) =>
      definition.defaultChords.some((chord) => chord.ctrl)
    );
    expect(bareCtrl.map((definition) => definition.id)).toEqual([]);
  });

  it('only binds crease-pattern defaults to actions the UI can run', () => {
    const actionById = new Map<string, (typeof ORISTUDIO_CP_ACTIONS)[number]>(
      ORISTUDIO_CP_ACTIONS.map((action) => [action.id, action])
    );

    const notReady = boundDefinitions()
      .filter((definition) => definition.scope === 'crease-pattern')
      .filter((definition) => !ROUTED_CHORD_EXCEPTIONS.has(definition.id))
      .filter((definition) => !EDIT_VERB_CHORD_EXCEPTIONS.has(definition.id))
      .filter((definition) => actionById.get(definition.id)?.uiStatus !== 'ready')
      .map(
        (definition) => `${definition.id}=${definition.defaultChords.map(keyChordId).join(',')}`
      );

    expect(notReady).toEqual([]);
  });

  it('leaves every hidden crease-pattern action unbound, unless it arms a visible one', () => {
    // `handleShortcutKeyDown` dispatches on the registry, not on placement, so a
    // chord on a hidden action still selects it — with no rail button to show it
    // is active. Hiding a tool therefore has to take its chord out of
    // `ORIEDITA_DEFAULTS` too, which is what this catches.
    //
    // The exception is a merged tool's non-host variant. It is hidden because it
    // has no button *of its own*, but `handleCpToolAction` arms its host and sets
    // the mode, so the rail does light up — see `cpVariantHostAction`. That is
    // how E keeps upstream's `lengthenCrease2Action` binding.
    const hiddenIds = new Set<string>(
      cpHiddenActions()
        .filter(
          (action) => action.kind !== 'command' || cpVariantHostAction(action).id === action.id
        )
        .map((action) => action.id)
    );

    const boundButHidden = boundDefinitions()
      .filter((definition) => hiddenIds.has(definition.id))
      .filter((definition) => !ROUTED_CHORD_EXCEPTIONS.has(definition.id))
      .map(
        (definition) => `${definition.id}=${definition.defaultChords.map(keyChordId).join(',')}`
      );

    expect(boundButHidden).toEqual([]);
  });

  it('classifies every default chord it binds', () => {
    for (const definition of boundDefinitions()) {
      if (WEB_INERT_DEFAULTS.has(definition.id)) continue;
      for (const chord of definition.defaultChords) {
        expect(classifyReservedKey(chord, 'web')).not.toBe('hard-reserved');
      }
    }
  });
});

/**
 * The adopted single-key layout, pinned key-by-key. `ORIEDITA_DEFAULTS` is
 * matched by `upstreamAction`, so a command whose upstream changes would
 * silently lose its key without this table.
 */
const EXPECTED_SINGLE_KEY_LAYOUT: ReadonlyArray<[chord: string, actionId: string]> = [
  // Tool / mode
  ['q', 'cp.action.crease-select'],
  ['w', 'cp.action.crease-move'],
  ['2', 'cp.action.crease-copy'],
  // Line types (left-hand home row)
  ['a', 'cp.action.line-type.mountain'],
  ['s', 'cp.action.line-type.valley'],
  ['d', 'cp.action.line-type.edge'],
  ['f', 'cp.action.line-type.auxiliary'],
  // Draw / construct
  ['z', 'cp.action.draw-crease'],
  ['space', 'cp.action.draw-crease-restricted'],
  ['m', 'cp.action.symmetric-draw'],
  ['y', 'cp.action.perpendicular-draw'],
  ['b', 'cp.action.square-bisector'],
  // Upstream's own binding, unchanged by the tool merge: naming a variant in a
  // chord arms the merged Extend Line tool *in that variant's mode*, so E still
  // means "extend, keeping each crease's colour".
  ['e', 'cp.action.lengthen-crease-same-color'],
  ['t', 'cp.action.vertex-make-angularly-flat-foldable'],
  ['r', 'cp.action.draw-crease-angle-restricted5'],
  ['h', 'cp.action.fish-bone-draw'],
  // Mountain / valley
  ['c', 'cp.action.crease-toggle-mv'],
  ['x', 'cp.action.crease-make-mv'],
  // Fold
  ['g', 'cp.action.folding-estimate'],
  ['shift+g', FOLD_WITH_LAYER_ORDER_SHORTCUT_ID],
];

describe('adopted single-key layout', () => {
  // The simulator scope is excluded on purpose. It reuses several of these keys
  // -- Space, F, C, R -- and that is the design: it is pushed ahead of
  // `crease-pattern` only while a simulation owns the keyboard, so the same
  // chord reaches the fold then and the CP tool the rest of the time. Asserting
  // global chord uniqueness would forbid exactly what the scope stack exists to
  // allow. The arbitration itself is covered in shortcutDispatcher.test.ts.
  // `references` and `diagram` are the same kind of scope -- present only while
  // their panel is mounted -- and share the simulator's arrows.
  const byChord = new Map<string, string[]>();
  for (const definition of SHORTCUT_DEFINITIONS) {
    if (isConditionalShortcutScope(definition.scope)) continue;
    for (const chord of definition.defaultChords) {
      const id = keyChordId(chord);
      byChord.set(id, [...(byChord.get(id) ?? []), definition.id]);
    }
  }

  it('reuses crease-pattern keys in the simulator scope, deliberately', () => {
    const simulatorChords = new Set(
      SHORTCUT_DEFINITIONS.filter((d) => d.scope === 'simulator').flatMap((d) =>
        d.defaultChords.map(keyChordId)
      )
    );
    // If these stop overlapping the layout above, the scope stack has become
    // unnecessary and should be reconsidered rather than left in place.
    expect(simulatorChords.has('space')).toBe(true);
    expect(simulatorChords.has('f')).toBe(true);
    expect(simulatorChords.has('c')).toBe(true);
    expect(simulatorChords.has('r')).toBe(true);
  });

  it('keeps the references scope off the crease-pattern letters', () => {
    // Unlike the simulator, References has no reason to take a CP tool's key:
    // it is a separate workspace, never an inline window over the Edit canvas.
    // Its chords may coincide with the simulator's (the two scopes are never in
    // the stack together), but not with a `global` or `crease-pattern` binding
    // that always claims its key.
    //
    // The `viewport` scope is excluded, and that is a claim about the runtime
    // rather than a softened rule: a viewport chord is dispatched through
    // `executors.viewport`, which is registered by whichever panel owns the
    // active viewport surface — and the References workspace mounts none, so
    // `executeShortcut` finds no executor and every `viewport.*` binding already
    // falls straight through there. Shadowing one costs nothing. That is why
    // `references.clearTarget` may take Escape, which `viewport.cancel` claims
    // in the Edit workspace and cannot claim here.
    const alwaysPresent = new Set(
      SHORTCUT_DEFINITIONS.filter(
        (d) =>
          !isConditionalShortcutScope(d.scope) &&
          d.scope !== 'viewport' &&
          !shortcutMayDecline(d.id)
      ).flatMap((d) => d.defaultChords.map(keyChordId))
    );
    const collisions = SHORTCUT_DEFINITIONS.filter((d) => d.scope === 'references').flatMap((d) =>
      d.defaultChords
        .map(keyChordId)
        .filter((chord) => alwaysPresent.has(chord))
        .map((chord) => `${d.id}=${chord}`)
    );
    // The one exception, asked for by name (Zach, 2026-09-16): Space plays a
    // step's fold, as it plays the simulator's. The crease-pattern binding it
    // shadows arms the grid-restricted line tool, which while References is
    // mounted would change the Edit workspace's tool out of sight — so taking
    // the key here spares the reader a surprise rather than costing one. An
    // allow-list, so a second collision still fails.
    expect(collisions).toEqual(['references.playFold=space']);
  });

  it('keeps the diagram scope off every always-present chord, and off Escape', () => {
    // The Diagram is a workspace of its own, like References, so it has no
    // reason to take a key that a `global` binding always claims. Its arrows
    // and Enter coincide only with conditional and declining bindings
    // (References' steps, the fold-angle solutions), which are never live
    // where the Diagram is. Enter is here rather than on the viewport surface
    // because `viewport.solveAnglesApply` holds it there, and the dispatcher
    // runs only a scope's first match; its executor declines for a focused
    // control, so a focused button keeps it. Escape stays off it: it is
    // `viewport.cancel` and its ladder.
    //
    // `crease-pattern` is left out, and that is a claim about the stack: the
    // diagram scope is pushed only in the Diagram's own context, where the
    // crease-pattern scope never is (`shortcutRuntime.test.ts`), so Annotate's tool
    // letters may be a crease-pattern tool's too.
    const alwaysPresent = new Set(
      SHORTCUT_DEFINITIONS.filter(
        (d) =>
          !isConditionalShortcutScope(d.scope) &&
          d.scope !== 'viewport' &&
          d.scope !== 'crease-pattern' &&
          !shortcutMayDecline(d.id)
      ).flatMap((d) => d.defaultChords.map(keyChordId))
    );
    const diagramChords = SHORTCUT_DEFINITIONS.filter((d) => d.scope === 'diagram').flatMap((d) =>
      d.defaultChords.map(keyChordId)
    );
    expect(diagramChords.filter((chord) => alwaysPresent.has(chord))).toEqual([]);
    expect(diagramChords).not.toContain('escape');
  });

  it('keeps the fold scope conditional, off every always-present chord, and off Escape', () => {
    // The Diagram's arrangement, for the Diagram's reasons: the scope is
    // pushed only in Fold's own context, while its panel holds an executor,
    // and Escape is `viewport.cancel` and its ladder there too (D14). Empty
    // until the panel binds its verbs; this is the guard they land under.
    expect(isConditionalShortcutScope('fold')).toBe(true);
    const alwaysPresent = new Set(
      SHORTCUT_DEFINITIONS.filter(
        (d) =>
          !isConditionalShortcutScope(d.scope) &&
          d.scope !== 'viewport' &&
          d.scope !== 'crease-pattern' &&
          !shortcutMayDecline(d.id)
      ).flatMap((d) => d.defaultChords.map(keyChordId))
    );
    const foldChords = SHORTCUT_DEFINITIONS.filter((d) => d.scope === 'fold').flatMap((d) =>
      d.defaultChords.map(keyChordId)
    );
    expect(foldChords.filter((chord) => alwaysPresent.has(chord))).toEqual([]);
    expect(foldChords).not.toContain('escape');
  });

  it.each(EXPECTED_SINGLE_KEY_LAYOUT)('binds %s to %s', (chord, actionId) => {
    expect(byChord.get(chord)).toEqual([actionId]);
  });

  it('binds the view-rotation chords', () => {
    expect(byChord.get('3')).toEqual(['viewport.rotateCcw']);
    expect(byChord.get('4')).toEqual(['viewport.rotateCw']);
  });

  it('keeps the bare zoom chords alongside the accel ones', () => {
    expect(byChord.get('6')).toEqual(['viewport.zoomIn']);
    expect(byChord.get('5')).toEqual(['viewport.zoomOut']);
    expect(byChord.get('primary+=')).toEqual(['viewport.zoomIn']);
    expect(byChord.get('primary+-')).toEqual(['viewport.zoomOut']);
  });

  it('leaves the keys the remap freed unbound', () => {
    // V/L/P/N were pre-adoption line-type and draw keys. M was too, and is now
    // reused for Mirror Line (asserted above).
    for (const freed of ['v', 'l', 'p', 'n']) {
      expect(byChord.get(freed)).toBeUndefined();
    }
  });

  it('marks exactly the viewport verbs whose CP executor can decline', () => {
    // Pinned rather than spot-checked, so widening the set is a deliberate edit
    // with a test to update. The conflict rules read this: a verb in here is
    // transparent when something else wants its chord, and one outside it is an
    // ordinary blocker the user may evict. Membership mirrors the arms of
    // `CreasePatternPanel`'s viewport switch that can answer `false`.
    const declining = SHORTCUT_DEFINITIONS.filter((definition) =>
      shortcutMayDecline(definition.id)
    ).map((definition) => definition.id);
    expect(declining).toEqual([
      'viewport.solveAnglesPrevious',
      'viewport.solveAnglesNext',
      'viewport.solveAnglesApply',
      'viewport.delete',
    ]);
  });

  it('leaves reset-rotation available but unbound by default', () => {
    // Deliberately chordless: the toolbar exposes it, and no key is worth
    // spending on an action reachable from the readout button.
    const reset = SHORTCUT_DEFINITIONS.find((d) => d.id === 'viewport.resetRotation');
    expect(reset).toBeDefined();
    expect(reset!.defaultChords).toEqual([]);
  });
});
