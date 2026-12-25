import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettingsStore } from '../../store/settingsStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { switchAllFoldLines } from './foldLineActions';
import { allFoldLines } from './foldLineSwitches';
import { allFoldLinesNote } from './foldLineWords';

/**
 * The Step pane's switch for the whole diagram, bound to the store: every
 * step's fold lines, and those of the steps to come. It shows as on from the
 * press, while a long sequence's lines are worked out, and takes no other
 * press until they land.
 */
export function useAllFoldLines() {
  const { t } = useTranslation();
  const diagram = useWorkspaceStore((state) => state.diagram);
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const setting = useSettingsStore((state) => state.diagramAutoFoldLines);
  const [turningOn, setTurningOn] = useState(false);
  const shown = useMemo(() => allFoldLines(diagram, setting), [diagram, setting]);
  const set = useCallback(
    (on: boolean) => {
      if (turningOn) return;
      setTurningOn(on);
      void switchAllFoldLines(on).finally(() => setTurningOn(false));
    },
    [turningOn]
  );
  return {
    checked: turningOn || shown.checked,
    note: turningOn ? '' : allFoldLinesNote(shown, t),
    readOnly,
    set,
  };
}
