import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { toast } from 'sonner';
import { shallow } from 'zustand/shallow';
import { useShallow } from 'zustand/react/shallow';
import {
  ANALYTICS_EVENTS,
  track,
  type PaperPresetExportSource,
  type PaperPresetName,
} from '../../../analytics';
import { paperPresetLabel } from '../../../i18n/enumLabels';
import {
  BUILT_IN_PAPER_PRESETS,
  PAPER_PRESET_FILE_EXTENSION,
  parsePaperStylePreset,
  serializePaperStylePreset,
  type PaperPresetParseFailure,
} from '../../../lib/paper/paperPresets';
import type { PaperStyle, PaperStyleField } from '../../../lib/paper/paperStyle';
import {
  paperPresetRowLabel,
  paperPresetRows,
  type PaperPresetRow,
} from '../../../lib/paperPresetRows';
import {
  paperStyleInUse,
  withExportStyle,
  withStyleAdded,
  withStyleDeleted,
  withStyleEdited,
  withStyleImported,
  withStyleOnScreen,
  withStyleRenamed,
  withStylesNamed,
  type PaperStyleNames,
} from '../../../lib/paperStyleList';
import { exportFilename } from '../../../platform/exportFilename';
import { getFileService, type FileService } from '../../../platform/fileService';
import { useSettingsStore } from '../../../store/settingsStore';
import { paperStylesIn, type PaperStyleHistory } from './paperStyleHistory';

export interface PaperEditOptions {
  /** Names a control that writes as it is dragged: the drag is one step to undo, and no other's. */
  run?: string;
}

/**
 * The paper styles as they are saved, and everything Settings ▸ Paper does to them. It is the same
 * object for as long as something is dragged: what follows a drag takes the `LivePaperStyles`.
 */
export interface PaperStylesBinding {
  /** The person's own, newest first, then the built-ins. */
  rows: PaperPresetRow[];
  /** The one on screen. */
  inUse: PaperPresetRow;
  /** The one exported pictures use, or null for the one on screen. */
  exportsUse: PaperPresetRow | null;
  nameOf: (row: PaperPresetRow) => string;
  /** Changes a field of the style on screen, or of a copy of it when it is a built-in. */
  edit: (
    field: PaperStyleField,
    to: (style: PaperStyle) => PaperStyle,
    options?: PaperEditOptions
  ) => void;
  use: (row: PaperPresetRow) => void;
  setExportsUse: (row: PaperPresetRow | null) => void;
  /** A new style, a copy of the one on screen. */
  add: () => void;
  duplicate: (row: PaperPresetRow) => void;
  rename: (row: PaperPresetRow, name: string) => void;
  remove: (row: PaperPresetRow) => void;
  /** A style from a file the person picks, on screen. Whether one came of it. */
  importFile: () => Promise<boolean>;
  exportFile: (row: PaperPresetRow, source: PaperPresetExportSource) => Promise<void>;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

/** A style as the analytics name it: a built-in's id, `custom` for anything of the person's own. */
function countedName(row: PaperPresetRow): PaperPresetName {
  return row.builtIn ?? 'custom';
}

export function usePaperStyles(
  history: PaperStyleHistory,
  fileService?: FileService
): PaperStylesBinding {
  const { t } = useTranslation();
  const names = useMemo<PaperStyleNames>(
    () => ({
      builtIn: BUILT_IN_PAPER_PRESETS.map(({ id }) => paperPresetLabel(t, id)),
      copyOfBuiltIn: (id) =>
        id === 'default'
          ? t('dialogs:settings.paper.styles.myDefault', 'My Default')
          : t('dialogs:settings.paper.styles.myDiagram', 'My Diagram'),
      unnamed: t('dialogs:settings.paper.styles.myStyle', 'My style'),
    }),
    [t]
  );

  // A style changed in a pane while a built-in was in use has no name until now.
  const stored = useSettingsStore(useShallow(paperStylesIn));
  const styles = useMemo(() => withStylesNamed(stored, names), [stored, names]);
  useLayoutEffect(() => {
    if (styles !== stored) useSettingsStore.getState().setPaperStyles(styles);
  }, [stored, styles]);

  const canUndo = useSyncExternalStore(history.subscribe, history.canUndo);
  const canRedo = useSyncExternalStore(history.subscribe, history.canRedo);

  // What one press drags is one step to undo, however long it rests on the way.
  useEffect(() => {
    const press = ({ type }: PointerEvent) => history.press(type === 'pointerdown');
    const kinds = ['pointerdown', 'pointerup', 'pointercancel'] as const;
    for (const kind of kinds) window.addEventListener(kind, press, true);
    window.addEventListener('pagehide', history.settle);
    return () => {
      for (const kind of kinds) window.removeEventListener(kind, press, true);
      window.removeEventListener('pagehide', history.settle);
      history.press(false);
    };
  }, [history]);

  const actions = useMemo(() => {
    const files = () => fileService ?? getFileService();
    const extension = PAPER_PRESET_FILE_EXTENSION.slice(1);
    const nameOf = (row: PaperPresetRow) => paperPresetRowLabel(t, row);
    /** A row with its style as of now, which a drag may have changed since the list was drawn. */
    const asOfNow = (row: PaperPresetRow) =>
      paperPresetRows(history.styles().paperStyle.presets).find(({ key }) => key === row.key) ??
      row;
    const add = (name: string, style: PaperStyle, how: 'new' | 'duplicate') => {
      history.change((now) => withStyleAdded(now, { version: 1, name, style }, names));
      track(ANALYTICS_EVENTS.paperPresetSaved, { how });
    };
    return {
      nameOf,
      edit: (field, to, { run } = {}) => {
        let copied = false;
        const isStep = history.change(
          (now) => {
            const next = withStyleEdited(now, to(now.paperStyle.display), names);
            copied = next.paperStyle.presets.length > now.paperStyle.presets.length;
            return next;
          },
          run && `${field} ${run}`
        );
        if (copied) track(ANALYTICS_EVENTS.paperPresetSaved, { how: 'edit' });
        if (isStep) track(ANALYTICS_EVENTS.paperStyleChanged, { source: 'settings', field });
      },
      use: (row) => {
        if (!history.change((now) => withStyleOnScreen(now, asOfNow(row)))) return;
        track(ANALYTICS_EVENTS.paperPresetApplied, { slot: 'display', preset: countedName(row) });
      },
      setExportsUse: (row) => {
        const wasLinked = history.styles().paperStyle.export === null;
        if (!history.change((now) => withExportStyle(now, row && asOfNow(row)))) return;
        if (wasLinked !== (row === null)) {
          track(ANALYTICS_EVENTS.paperExportLinkChanged, { linked: row === null });
        }
        if (row) {
          track(ANALYTICS_EVENTS.paperPresetApplied, { slot: 'export', preset: countedName(row) });
        }
      },
      add: () =>
        add(
          t('dialogs:settings.paper.styles.new', 'New style'),
          history.styles().paperStyle.display,
          'new'
        ),
      duplicate: (row) =>
        add(
          t('dialogs:settings.paper.styles.copyOf', '{{name}} copy', { name: nameOf(row) }),
          asOfNow(row).preset.style,
          'duplicate'
        ),
      rename: (row, name) => {
        history.change((now) => withStyleRenamed(now, row.preset.name, name, names));
      },
      remove: (row) => {
        if (!history.change((now) => withStyleDeleted(now, row.preset.name))) return;
        sayDeleted(t, nameOf(row), history.undo);
      },
      importFile: async () => {
        const file = await files().openTextFile({
          title: t('dialogs:settings.paper.importTitle', 'Import Paper Style'),
          extensions: [extension],
        });
        if (!file) return false;
        const read = parsePaperStylePreset(file.text);
        if (!read.ok) {
          track(ANALYTICS_EVENTS.paperPresetImported, { succeeded: false, reason: read.reason });
          toast.error(importFailureMessage(t, read.reason));
          return false;
        }
        track(ANALYTICS_EVENTS.paperPresetImported, { succeeded: true });
        history.change((now) => withStyleImported(now, read.preset, names));
        return true;
      },
      exportFile: async (row, source) => {
        const name = nameOf(row);
        const saved = await files().saveTextFile({
          title: t('dialogs:settings.paper.exportTitle', 'Export Paper Style'),
          contents: serializePaperStylePreset(asOfNow(row).preset),
          suggestedName: exportFilename(name, extension),
          path: null,
          extensions: [extension],
        });
        if (!saved) return;
        track(ANALYTICS_EVENTS.paperPresetExported, { source, preset: countedName(row) });
        toast.success(t('toasts:paperPreset.exported', 'Exported {{name}}', { name: saved.name }));
      },
      undo: history.undo,
      redo: history.redo,
    } satisfies Partial<PaperStylesBinding>;
  }, [fileService, history, names, t]);

  const list = useMemo(() => {
    const { paperStyle } = styles;
    const all = paperPresetRows(paperStyle.presets);
    return {
      rows: [
        ...all.filter((row) => row.builtIn === null).reverse(),
        ...all.filter((row) => row.builtIn !== null),
      ],
      // `withStylesNamed` leaves neither slot without one.
      inUse: paperStyleInUse(paperStyle, 'display') as PaperPresetRow,
      exportsUse: paperStyle.export === null ? null : paperStyleInUse(paperStyle, 'export'),
    };
  }, [styles]);

  return useMemo(
    () => ({ ...list, ...actions, canUndo, canRedo }),
    [actions, canRedo, canUndo, list]
  );
}

/** A deletion's message. Its Undo is of that step: a change to the styles, wherever, puts it away. */
function sayDeleted(t: TFunction, name: string, undo: () => void): void {
  const message = toast(t('toasts:paperPreset.deleted', 'Deleted {{name}}', { name }), {
    action: { label: t('common:actions.undo', 'Undo'), onClick: undo },
    onDismiss: () => stop(),
    onAutoClose: () => stop(),
  });
  const deleted = paperStylesIn(useSettingsStore.getState());
  const stop = useSettingsStore.subscribe((state) => {
    if (shallow(paperStylesIn(state), deleted)) return;
    stop();
    toast.dismiss(message);
  });
}

function importFailureMessage(t: TFunction, reason: PaperPresetParseFailure): string {
  switch (reason) {
    case 'invalid-json':
      return t('toasts:paperPreset.invalidJson', 'That file is not JSON');
    case 'not-a-preset':
      return t(
        'toasts:paperPreset.notAPreset',
        'That file is not a paper style: it needs a name and a style'
      );
  }
}
