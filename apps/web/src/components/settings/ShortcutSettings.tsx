import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, RotateCcw, Search, X } from 'lucide-react';
import { ANALYTICS_EVENTS, track } from '../../analytics';
import {
  shortcutActionLabel,
  shortcutCategoryLabel,
  shortcutScopeLabel,
} from '../../i18n/shortcutLabels';
import {
  describeReservedKey,
  formatKeyChord,
  getDefaultShortcutChords,
  getResolvedShortcuts,
  getShortcutDefinition,
  keyChordFromKeyboardEvent,
  SHORTCUT_DEFINITIONS,
  shortcutLabelForAction,
  type ShortcutActionId,
  type ShortcutDefaultsSource,
  type ShortcutDefinition,
  type ShortcutResolution,
} from '../../keyboard/shortcuts';
import { requestConfirmation } from '../../store/commandDialogStore';
import { useShortcutStore } from '../../store/shortcutStore';
import { Button } from '../ui/Button';
import { isComposingKey } from '../ui/fieldRows/isComposingKey';
import { IconButton } from '../ui/IconButton';
import { OrieditaImportDialog } from './OrieditaImportDialog';
import { SettingsCard, SettingsGroup, SettingsPage } from './SettingsPage';
import { SettingsToggleRow } from './SettingsToggleRow';
import {
  decideCapture,
  defaultsSourceMessage,
  diffDefaultsSource,
  reservedKeyMessage,
} from './shortcutCapture';
import { useSettingsEscape } from './settingsSection';
import styles from './ShortcutSettings.module.css';

/** Settings ▸ Shortcuts: which keys do what, and whose defaults they start from. */
export function ShortcutSettings() {
  const { t } = useTranslation();
  const overrides = useShortcutStore((state) => state.overrides);
  const defaultsSource = useShortcutStore((state) => state.defaultsSource);
  const setShortcut = useShortcutStore((state) => state.setShortcut);
  const assignShortcut = useShortcutStore((state) => state.assignShortcut);
  const clearShortcut = useShortcutStore((state) => state.clearShortcut);
  const resetShortcut = useShortcutStore((state) => state.resetShortcut);
  const resetAllShortcuts = useShortcutStore((state) => state.resetAllShortcuts);
  const setDefaultsSource = useShortcutStore((state) => state.setDefaultsSource);
  const resolution = useMemo<ShortcutResolution>(
    () => ({ overrides, defaultsSource }),
    [defaultsSource, overrides]
  );
  const [search, setSearch] = useState('');
  const [assignedOnly, setAssignedOnly] = useState(false);
  const [capturingId, setCapturingId] = useState<ShortcutActionId | null>(null);
  /**
   * Capture feedback, and the row it belongs to.
   *
   * Row-scoped because this list is long and scrolls. A single message line
   * above the table is off-screen exactly when it is needed — you are looking
   * at the row you just clicked, several screens down, and the refusal appears
   * somewhere you cannot see, so a key that *was* answered reads as a key that
   * did nothing. Every message this section produces is about one row, so none
   * of them ever needed to live anywhere else.
   */
  const [feedback, setFeedback] = useState<{
    actionId: ShortcutActionId;
    text: string;
  } | null>(null);
  const [importing, setImporting] = useState(false);

  const stopCapturing = () => {
    setCapturingId(null);
    setFeedback(null);
  };
  // A recording ends on Escape, and Settings stays open.
  useSettingsEscape(() => {
    if (!capturingId) return false;
    stopCapturing();
    return true;
  });

  useEffect(() => {
    if (!capturingId) return undefined;
    const say = (text: string | null) => setFeedback(text ? { actionId: capturingId, text } : null);
    const onKeyDown = (event: KeyboardEvent) => {
      // Nothing outside the recorder may *act* on a key typed into it — without
      // this, rebinding onto an already-assigned chord would run that action on
      // the way past. Propagation stops for every key; whether the key is also
      // taken away from the host is decided per chord below, and those are two
      // separate questions that this handler used to answer with one line.
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        setCapturingId(null);
        setFeedback(null);
        return;
      }
      const chord = keyChordFromKeyboardEvent(event);
      // Half a chord: every real one starts with a modifier held down. Leaving
      // it entirely alone costs nothing, since a bare modifier matches nothing.
      if (!chord) return;
      const reserved = describeReservedKey(chord);
      if (reserved.classification === 'hard-reserved') {
        // Refused *because the host owns the chord*, so preventDefault here
        // would take it from the host as well and hand it to nobody. That is
        // what stopped Cmd+Shift+I opening devtools while a capture was armed.
        say(reservedKeyMessage(t, chord, reserved.reason));
        return;
      }
      // Past here the chord is one we could hold, so it is ours to consume
      // whatever we decide about it.
      event.preventDefault();
      const definition = getShortcutDefinition(capturingId);
      if (!definition) return;
      const assignedMessage =
        reserved.classification === 'soft-reserved'
          ? reservedKeyMessage(t, chord, reserved.reason)
          : null;
      const decision = decideCapture(definition, chord, resolution);
      if (decision.kind === 'not-bindable') {
        say(
          t('dialogs:settings.shortcuts.notBindable', '{{label}} cannot take a shortcut yet.', {
            label: shortcutActionLabel(t, definition),
          })
        );
        return;
      }
      if (decision.kind === 'refuse') {
        say(
          t(
            'dialogs:settings.shortcuts.alreadyAssigned',
            '{{chord}} is already assigned to {{label}}.',
            { chord: formatKeyChord(chord), label: shortcutActionLabel(t, decision.blocker) }
          )
        );
        return;
      }
      if (decision.kind === 'unbind') {
        // Capture has to end before the confirmation opens: this listener runs in
        // the capture phase and swallows every key, including the dialog's own.
        const targetId = capturingId;
        const { blocker } = decision;
        const blockerLabel = shortcutActionLabel(t, blocker);
        setCapturingId(null);
        setFeedback(null);
        void requestConfirmation({
          title: t('dialogs:settings.shortcuts.unbindTitle', 'Unbind {{label}}?', {
            label: blockerLabel,
          }),
          message: t(
            'dialogs:settings.shortcuts.unbindMessage',
            '{{blocker}} uses {{chord}}. Assigning it to {{label}} leaves {{blocker}} unassigned.',
            {
              blocker: blockerLabel,
              chord: formatKeyChord(chord),
              label: shortcutActionLabel(t, definition),
            }
          ),
          confirmLabel: t('dialogs:settings.shortcuts.unbindConfirm', 'Unbind and assign'),
          tone: 'danger',
        }).then((confirmed) => {
          if (!confirmed) return;
          assignShortcut(targetId, chord, { unbind: [blocker.id] });
          say(assignedMessage);
        });
        return;
      }
      setShortcut(capturingId, chord);
      setCapturingId(null);
      say(assignedMessage);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [assignShortcut, capturingId, resolution, setShortcut, t]);

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return SHORTCUT_DEFINITIONS.filter((definition) => {
      const currentLabel = shortcutLabelForAction(definition.id, resolution);
      if (assignedOnly && !currentLabel) return false;
      if (!query) return true;
      return [
        definition.label,
        definition.category,
        definition.scope,
        definition.upstreamAction ?? '',
        currentLabel ?? '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }, [assignedOnly, resolution, search]);

  const groupedRows = useMemo(() => {
    return rows.reduce<Record<string, typeof rows>>((groups, row) => {
      groups[row.category] = groups[row.category] ?? [];
      groups[row.category].push(row);
      return groups;
    }, {});
  }, [rows]);

  const resetAll = () => {
    void requestConfirmation({
      title: t('dialogs:settings.shortcuts.resetAllTitle', 'Reset Shortcuts'),
      message: t(
        'dialogs:settings.shortcuts.resetAllMessage',
        'Restore all keyboard shortcuts to their defaults?'
      ),
      confirmLabel: t('dialogs:common.reset', 'Reset'),
      tone: 'danger',
    }).then((confirmed) => {
      if (!confirmed) return;
      resetAllShortcuts();
      stopCapturing();
    });
  };

  const changeDefaultsSource = (next: ShortcutDefaultsSource) => {
    stopCapturing();
    const diff = diffDefaultsSource(overrides, defaultsSource, next);
    // Which layout a user settles on is the one thing this feature exists to
    // learn; the chokepoint cannot see it, since the toggle is not a menu action.
    // An enum, and only after the switch actually happens.
    const commit = (source: ShortcutDefaultsSource) => {
      setDefaultsSource(source);
      track(ANALYTICS_EVENTS.shortcutDefaultsSourceChanged, { source });
    };
    // Nothing to warn about, so nothing to ask about.
    if (diff.changes.length === 0) {
      commit(next);
      return;
    }
    void requestConfirmation({
      title:
        next === 'oriedita'
          ? t('dialogs:settings.shortcuts.defaultsOrieditaTitle', 'Use Oriedita defaults?')
          : t('dialogs:settings.shortcuts.defaultsOriStudioTitle', 'Use Ori Studio defaults?'),
      message: defaultsSourceMessage(t, diff),
      confirmLabel:
        next === 'oriedita'
          ? t('dialogs:settings.shortcuts.defaultsOrieditaConfirm', 'Use Oriedita defaults')
          : t('dialogs:settings.shortcuts.defaultsOriStudioConfirm', 'Use Ori Studio defaults'),
    }).then((confirmed) => {
      if (!confirmed) return;
      commit(next);
    });
  };

  const searchLabel = t('dialogs:settings.shortcuts.search', 'Search shortcuts');
  const resetAllLabel = t('dialogs:settings.shortcuts.resetAll', 'Reset All');

  return (
    <SettingsPage>
      <div className={styles.head}>
        <div className={styles.toolbar}>
          <label className={styles.search}>
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              value={search}
              placeholder={searchLabel}
              aria-label={searchLabel}
              onChange={(event) => setSearch(event.target.value)}
              // Chrome and Safari clear it by themselves, and Firefox does not.
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || !search || isComposingKey(event)) return;
                event.preventDefault();
                setSearch('');
              }}
            />
          </label>
          <Button
            variant="secondary"
            isActive={assignedOnly}
            aria-pressed={assignedOnly}
            onClick={() => setAssignedOnly((only) => !only)}
          >
            {t('dialogs:settings.shortcuts.assigned', 'Assigned')}
          </Button>
          <Button variant="secondary" onClick={() => setImporting(true)}>
            <Download size={14} aria-hidden="true" />
            {t('dialogs:settings.shortcuts.importOriedita', 'Import from Oriedita...')}
          </Button>
          {/*
            Icon-only, and last. It wipes every binding, yet as a labelled button
            it was the widest control here. Rare plus destructive is what an icon
            with a tooltip is for, and it still confirms before acting.
          */}
          <IconButton title={resetAllLabel} aria-label={resetAllLabel} onClick={resetAll}>
            <RotateCcw size={15} />
          </IconButton>
        </div>
        {/* A preference, not a third filter: it is the table the whole list resolves against. */}
        <SettingsCard>
          <SettingsToggleRow
            label={t('dialogs:settings.shortcuts.useOrieditaDefaults', 'Use Oriedita defaults')}
            description={t(
              'dialogs:settings.shortcuts.useOrieditaDefaultsHint',
              "Oriedita's crease-pattern keys: M, V and L for line types, F to fold, R to mirror. Shortcuts you set yourself are left alone."
            )}
            checked={defaultsSource === 'oriedita'}
            onChange={(checked) => changeDefaultsSource(checked ? 'oriedita' : 'ori-studio')}
          />
        </SettingsCard>
      </div>

      {/*
        Mounted only while open so the dialog starts from a clean slate each
        time — it owns a multi-step flow (pick file, review plan, apply), and a
        cancelled run must not leave a stale plan behind the next one.
      */}
      {importing && <OrieditaImportDialog onClose={() => setImporting(false)} />}

      {Object.entries(groupedRows).map(([category, definitions]) => (
        <SettingsGroup key={category} title={shortcutCategoryLabel(t, category)}>
          <SettingsCard>
            {definitions.map((definition) => (
              <ShortcutRow
                key={definition.id}
                definition={definition}
                resolution={resolution}
                capturing={capturingId === definition.id}
                message={feedback?.actionId === definition.id ? feedback.text : null}
                onCapture={() => {
                  setCapturingId(definition.id);
                  setFeedback(null);
                }}
                onStop={stopCapturing}
                onClear={() => {
                  clearShortcut(definition.id);
                  stopCapturing();
                }}
                onReset={() => {
                  resetShortcut(definition.id);
                  stopCapturing();
                }}
              />
            ))}
          </SettingsCard>
        </SettingsGroup>
      ))}
    </SettingsPage>
  );
}

/** One command and its keys: press them to record others. */
function ShortcutRow({
  definition,
  resolution,
  capturing,
  message,
  onCapture,
  onStop,
  onClear,
  onReset,
}: {
  definition: ShortcutDefinition;
  resolution: ShortcutResolution;
  capturing: boolean;
  /** What the last key pressed in this row came to, when that needs saying. */
  message: string | null;
  onCapture: () => void;
  onStop: () => void;
  onClear: () => void;
  onReset: () => void;
}) {
  const { t } = useTranslation();
  const nameId = useId();
  const keysId = useId();
  const keys = useRef<HTMLButtonElement>(null);
  const currentLabel = shortcutLabelForAction(definition.id, resolution);
  const actionLabel = shortcutActionLabel(t, definition);
  const changed = Object.prototype.hasOwnProperty.call(resolution.overrides, definition.id);
  // The active source's defaults, so what the row was and its reset button
  // agree about what "default" means.
  const defaultLabel = getDefaultShortcutChords(definition.id, resolution.defaultsSource)
    .map((chord) => formatKeyChord(chord))
    .join(' / ');
  // A chord this host never delivers. The row printed it like any other, so
  // File ▸ New advertised Cmd+N in a browser that takes it before the page — a
  // shortcut that has never once fired there.
  const inert = getResolvedShortcuts(definition.id, resolution).find(
    (chord) => describeReservedKey(chord).classification === 'hard-reserved'
  );
  const inertMessage = inert
    ? reservedKeyMessage(t, inert, describeReservedKey(inert).reason)
    : null;
  const clearLabel = t('dialogs:settings.shortcuts.clear', 'Clear {{label}} shortcut', {
    label: actionLabel,
  });
  const resetLabel = t('dialogs:settings.shortcuts.reset', 'Reset {{label}} shortcut', {
    label: actionLabel,
  });
  /** Clear and Reset have nothing left to do once they are done: the keyboard goes on from the keys. */
  const goOnFromKeys = () => keys.current?.focus({ preventScroll: true });

  return (
    <div
      className={styles.row}
      data-shortcut={definition.id}
      data-shortcut-label={actionLabel}
      data-changed={changed || undefined}
    >
      <span className={styles.copy}>
        <span className={styles.name} id={nameId}>
          {actionLabel}
        </span>
        <small className={styles.scope}>
          {shortcutScopeLabel(t, definition.scope)}
          {definition.upstreamAction ? ` - ${definition.upstreamAction}` : ''}
          {inert ? ` - ${t('dialogs:settings.shortcuts.inactiveHere', 'not active here')}` : ''}
          {/* Only where it is not what the row already says. */}
          {changed && defaultLabel
            ? ` - ${t('dialogs:settings.shortcuts.defaultKeys', 'default {{chord}}', {
                chord: defaultLabel,
              })}`
            : ''}
        </small>
      </span>
      <button
        ref={keys}
        type="button"
        id={keysId}
        className={styles.keys}
        aria-labelledby={`${nameId} ${keysId}`}
        data-shortcut-keys=""
        data-capturing={capturing || undefined}
        data-inert={inert ? true : undefined}
        data-empty={!currentLabel || undefined}
        title={inertMessage ?? undefined}
        // Safari gives a button no focus of its own when it is pressed.
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          onCapture();
        }}
        // Abandoning the recorder has to end the session, because an armed
        // capture swallows every keystroke in the *whole app* — click "Press
        // keys", change your mind, click anywhere else, and the keyboard is dead
        // with nothing on screen saying why. Focus is the honest signal for
        // "still recording": the button holds it for exactly as long as the
        // session should last, and keys cannot move it because the handler
        // consumes them.
        onBlur={() => {
          if (capturing) onStop();
        }}
      >
        {capturing
          ? t('dialogs:settings.shortcuts.pressKeys', 'Press keys')
          : (currentLabel ?? t('dialogs:settings.shortcuts.unassigned', 'Not set'))}
      </button>
      <span className={styles.verb} data-off={!currentLabel || undefined}>
        <IconButton
          size="sm"
          title={clearLabel}
          aria-label={clearLabel}
          disabled={!currentLabel}
          onClick={() => {
            goOnFromKeys();
            onClear();
          }}
        >
          <X size={13} />
        </IconButton>
      </span>
      <span className={styles.verb} data-off={!changed || undefined}>
        <IconButton
          size="sm"
          title={resetLabel}
          aria-label={resetLabel}
          disabled={!changed}
          onClick={() => {
            goOnFromKeys();
            onReset();
          }}
        >
          <RotateCcw size={13} />
        </IconButton>
      </span>
      {message && (
        // `assertive`, not `polite`: this answers a key the user just pressed,
        // and a polite region waits for a pause that someone trying chords in
        // quick succession never gives.
        <p className={styles.message} role="alert" aria-live="assertive">
          {message}
        </p>
      )}
    </div>
  );
}
