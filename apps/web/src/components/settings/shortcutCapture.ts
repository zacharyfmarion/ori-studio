/**
 * What Settings ▸ Shortcuts asks of the keymap: what capturing a chord does about whoever already
 * answers it, what switching the default layout changes, and what each is said as.
 *
 * Pure: no React, no store.
 */
import type { TFunction } from 'i18next';
import { shortcutActionLabel } from '../../i18n/shortcutLabels';
import {
  findShortcutShadowing,
  formatKeyChord,
  getResolvedShortcuts,
  isConditionalShortcutScope,
  isShortcutBindable,
  keyChordEquals,
  keyChordId,
  SHORTCUT_DEFINITIONS,
  shortcutKeepsDefaultChords,
  shortcutMayDecline,
  type KeyChord,
  type ReservedKeyReason,
  type ShortcutDefaultsSource,
  type ShortcutDefinition,
  type ShortcutOverrides,
  type ShortcutResolution,
} from '../../keyboard/shortcuts';

/** Chords as one comparable string, so two resolutions can be diffed by value. */
function chordListId(chords: KeyChord[]): string {
  return chords.map((chord) => keyChordId(chord)).join(' ');
}

export interface DefaultsSourceChange {
  definition: ShortcutDefinition;
  /** Where the shortcut lands after the switch; empty means it becomes unassigned. */
  chords: KeyChord[];
}

export interface DefaultsSourceClash {
  definition: ShortcutDefinition;
  chord: KeyChord;
  blocker: ShortcutDefinition;
}

export interface DefaultsSourceDiff {
  changes: DefaultsSourceChange[];
  unaffectedCustomized: number;
  clashes: DefaultsSourceClash[];
}

/**
 * The always-in-stack definition that also answers `chord` under `resolution`.
 *
 * {@link findShortcutShadowing} reports a `hard` shadow only when the binding you
 * asked about is the one that *loses*. A source switch creates the collision in
 * both directions: the user's override can outrank a binding the new layout just
 * introduced, leaving that binding dead on arrival while the shadowing call
 * reports `conditional` because nothing outranks the override. Same collision,
 * same warning — so the co-claimant is looked up directly.
 *
 * Claimants that may not answer the chord are excluded, because they leave
 * nothing dead: a conditional scope (`simulator`, `references`) is in the stack
 * only while its panel owns the keyboard, so its chords coexist with CP tools by
 * design — but only across scopes, since within one the first match still wins
 * and the loser is dead. Likewise a viewport
 * binding that {@link shortcutMayDecline} hands the chord on when it does not
 * apply. Skipping the latter is what makes `Delete` name `edit.delete` — the
 * global binding a crease-pattern capture really costs — instead of
 * `viewport.delete`, which was never going to fight for it.
 *
 * Two definitions carrying one upstream action are one verb wearing two ids, so
 * they are not a collision either.
 */
function findChordCoClaimant(
  definition: ShortcutDefinition,
  chord: KeyChord,
  resolution: ShortcutResolution
): ShortcutDefinition | null {
  for (const candidate of SHORTCUT_DEFINITIONS) {
    if (candidate.id === definition.id) continue;
    // A conditional scope is a deferral only *across* scopes: `simulator` and
    // `references` sit in the stack solely while their panel owns the keyboard,
    // so their chords coexist with everyone else's. Within one such scope the
    // dispatcher still takes the first match, so the loser's chord is dead and
    // the collision is real — which is why this is scope-relative rather than a
    // blanket skip. Mirrors `mayNotAnswer` in findShortcutShadowing.
    if (
      candidate.scope !== definition.scope &&
      (isConditionalShortcutScope(definition.scope) || isConditionalShortcutScope(candidate.scope))
    ) {
      continue;
    }
    if (shortcutMayDecline(candidate.id)) continue;
    if (definition.upstreamAction && definition.upstreamAction === candidate.upstreamAction) {
      continue;
    }
    if (
      getResolvedShortcuts(candidate.id, resolution).some((candidateChord) =>
        keyChordEquals(candidateChord, chord)
      )
    ) {
      return candidate;
    }
  }
  return null;
}

/**
 * What switching the defaults source does to the keymap.
 *
 * Read back out of the resolver under each source rather than compared table to
 * table, so the confirmation counts cannot drift from the switch that follows.
 */
export function diffDefaultsSource(
  overrides: ShortcutOverrides,
  from: ShortcutDefaultsSource,
  to: ShortcutDefaultsSource
): DefaultsSourceDiff {
  const before: ShortcutResolution = { overrides, defaultsSource: from };
  const after: ShortcutResolution = { overrides, defaultsSource: to };
  const changes: DefaultsSourceChange[] = [];
  const clashes: DefaultsSourceClash[] = [];
  let unaffectedCustomized = 0;

  for (const definition of SHORTCUT_DEFINITIONS) {
    const nextChords = getResolvedShortcuts(definition.id, after);
    const changed =
      chordListId(getResolvedShortcuts(definition.id, before)) !== chordListId(nextChords);
    if (changed) changes.push({ definition, chords: nextChords });

    if (!Object.prototype.hasOwnProperty.call(overrides, definition.id)) continue;
    // Overrides survive the switch, so a key the user set by hand can end up
    // sitting on a different base. That is the one thing the switch can break
    // without being asked to, so it is named rather than resolved.
    const clash = nextChords
      .map((chord) => ({ chord, blocker: findChordCoClaimant(definition, chord, after) }))
      .find(
        (entry) =>
          entry.blocker !== null && findChordCoClaimant(definition, entry.chord, before) === null
      );
    if (clash?.blocker) {
      clashes.push({ definition, chord: clash.chord, blocker: clash.blocker });
    }
    // A customization the switch leaves colliding is the opposite of unaffected;
    // counting it in both lines reports one shortcut as two.
    if (!changed && !clash) unaffectedCustomized += 1;
  }
  return { changes, unaffectedCustomized, clashes };
}

/** How many moves the confirmation names before falling back to "and N others". */
const DEFAULTS_CHANGE_EXAMPLES = 3;

function describeDefaultsSourceChange(t: TFunction, change: DefaultsSourceChange): string {
  const label = shortcutActionLabel(t, change.definition);
  return change.chords.length > 0
    ? t('dialogs:settings.shortcuts.defaultsMove', '{{label}} moves to {{chord}}', {
        label,
        chord: change.chords.map((chord) => formatKeyChord(chord)).join(' / '),
      })
    : t('dialogs:settings.shortcuts.defaultsUnbind', '{{label}} becomes unassigned', { label });
}

export function defaultsSourceMessage(t: TFunction, diff: DefaultsSourceDiff): string {
  const examples = diff.changes
    .slice(0, DEFAULTS_CHANGE_EXAMPLES)
    .map((change) => describeDefaultsSourceChange(t, change));
  const remaining = diff.changes.length - examples.length;
  const parts = [
    t('dialogs:settings.shortcuts.defaultsChangeCount', {
      count: diff.changes.length,
      defaultValue_one: 'This changes 1 shortcut.',
      defaultValue_other: 'This changes {{count}} shortcuts.',
    }),
    remaining > 0
      ? t('dialogs:settings.shortcuts.defaultsChangeExamplesMore', {
          count: remaining,
          moves: examples.join(', '),
          defaultValue_one: '{{moves}}, and 1 other.',
          defaultValue_other: '{{moves}}, and {{count}} others.',
        })
      : t('dialogs:settings.shortcuts.defaultsChangeExamples', '{{moves}}.', {
          moves: examples.join(', '),
        }),
  ];
  if (diff.unaffectedCustomized > 0) {
    parts.push(
      t('dialogs:settings.shortcuts.defaultsChangeCustomized', {
        count: diff.unaffectedCustomized,
        defaultValue_one: '1 shortcut you customized is unaffected.',
        defaultValue_other: '{{count}} shortcuts you customized are unaffected.',
      })
    );
  }
  if (diff.clashes.length > 0) {
    const list = diff.clashes
      .slice(0, DEFAULTS_CHANGE_EXAMPLES)
      .map((clash) =>
        t(
          'dialogs:settings.shortcuts.defaultsClashItem',
          'your {{label}} is on {{chord}}, which {{blocker}} also uses',
          {
            label: shortcutActionLabel(t, clash.definition),
            chord: formatKeyChord(clash.chord),
            blocker: shortcutActionLabel(t, clash.blocker),
          }
        )
      )
      .join('; ');
    parts.push(
      t('dialogs:settings.shortcuts.defaultsChangeClash', {
        count: diff.clashes.length,
        clashes: list,
        defaultValue_one: '1 shortcut you customized now clashes: {{clashes}}.',
        defaultValue_other: '{{count}} shortcuts you customized now clash: {{clashes}}.',
      })
    );
  }
  return parts.join(' ');
}

/**
 * What to tell the user about a chord someone else owns.
 *
 * One message per {@link ReservedKeyReason} rather than one per strength: the
 * web refusal is worth softening with "the desktop app can" and the desktop
 * refusal is not, and a Windows warning about the web engine is a different
 * claim from a browser warning about reload.
 */
export function reservedKeyMessage(
  t: TFunction,
  chord: KeyChord,
  reason: ReservedKeyReason | null
): string | null {
  const values = { chord: formatKeyChord(chord) };
  switch (reason) {
    case 'browser-chrome':
      return t(
        'dialogs:settings.shortcuts.reserved',
        '{{chord}} is reserved by the browser. The desktop app can use it.',
        values
      );
    case 'browser-reload':
      return t(
        'dialogs:settings.shortcuts.softReserved',
        '{{chord}} was assigned, but some browsers may reserve it.',
        values
      );
    case 'app-menu':
      return t(
        'dialogs:settings.shortcuts.reservedAppMenu',
        '{{chord}} belongs to the macOS app menu. Binding it would stop that command working.',
        values
      );
    case 'webview-accelerator':
      return t(
        'dialogs:settings.shortcuts.softReservedWebview',
        '{{chord}} was assigned, but the desktop web engine may take it first.',
        values
      );
    case null:
      return null;
  }
}

export type CaptureDecision =
  | { kind: 'assign' }
  /** Something else owns the chord and may not be moved aside. */
  | { kind: 'refuse'; blocker: ShortcutDefinition }
  /** The target itself cannot hold a binding, whatever the chord is. */
  | { kind: 'not-bindable' }
  | { kind: 'unbind'; blocker: ShortcutDefinition };

/**
 * What capturing a chord should do about whoever already answers it.
 *
 * Asks {@link findShortcutShadowing}, not `findShortcutConflict`: the latter
 * answers `null` for a crease-pattern binding shadowing a global one, which is
 * exactly the collision a rebind creates.
 *
 * `kind` is not the whole answer though, because it is asked from one side: it
 * says `hard` only when the binding being captured is the one that *loses*. A
 * capture that outranks an always-in-stack claimant reads `conditional` — nothing
 * beats it — while leaving that claimant holding a chord it can never answer,
 * still displayed in this very list as though it worked. That is the same
 * collision seen from the other end, and the import path already treats both
 * directions alike (`blockedBy` in `importPlan.ts`: "if the import wins, the
 * blocker's chord is dead instead ... the fix is the same"). So a `conditional`
 * answer is re-asked as {@link findChordCoClaimant}, which ignores direction and
 * excludes the two non-collisions — a conditional-scope claimant in another
 * scope (`simulator`, `references`), in the stack only while its own panel owns
 * the keyboard, and one verb wearing two ids.
 */
export function decideCapture(
  definition: ShortcutDefinition,
  chord: KeyChord,
  resolution: ShortcutResolution
): CaptureDecision {
  // Asked before anything else, and shared with the importer: an action that
  // cannot hold an override must not be assignable here either. Capture had no
  // such check, so binding a not-implemented stub would destroy whatever held
  // the chord and then do nothing — the import refuses the same action outright.
  if (!isShortcutBindable(definition.id)) return { kind: 'not-bindable' };
  const shadowing = findShortcutShadowing(definition.id, chord, resolution);
  if (!shadowing) return { kind: 'assign' };
  const blocker =
    shadowing.kind === 'hard'
      ? shadowing.definition
      : findChordCoClaimant(definition, chord, resolution);
  // Two definitions carrying one upstream action are one verb wearing two ids,
  // so the chord reaches what the user meant either way.
  //
  // A capture that {@link shortcutMayDecline} displaces nothing either: it hands
  // the chord on when it does not apply, so whatever it outranks still answers
  // the rest of the time — the mechanism `viewport.delete` and `edit.delete`
  // already coexist through. The `blocker.scope !== 'viewport'` guard is what
  // keeps that from swallowing a same-scope collision: within one scope the
  // dispatcher takes the first definition matching the chord and, if that one
  // declines, continues to the next *scope* rather than the next definition —
  // so a viewport sibling on the same chord is unreachable, decline or not.
  //
  // This clause used to read `definition.scope === 'viewport'`, which handed the
  // same free pass to `viewport.zoomOut` — a capture that would have killed the
  // blocker outright, silently.
  if (
    !blocker ||
    (definition.upstreamAction && definition.upstreamAction === blocker.upstreamAction) ||
    (shortcutMayDecline(definition.id) && blocker.scope !== 'viewport')
  ) {
    return { kind: 'assign' };
  }
  // Undo/Redo merge their overrides with the defaults instead of replacing them,
  // so unbinding them would promise a change that cannot happen. That is the only
  // binding left that cannot be offered: a declining blocker never reaches here
  // (it is transparent, so `findChordCoClaimant` reports what sits beneath it
  // instead), and every other viewport binding owns its chord outright and is
  // evictable like anything else.
  if (shortcutKeepsDefaultChords(blocker.id)) {
    return { kind: 'refuse', blocker };
  }
  return { kind: 'unbind', blocker };
}
