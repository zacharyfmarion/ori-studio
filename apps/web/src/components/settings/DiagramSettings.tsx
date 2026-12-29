import { useTranslation } from 'react-i18next';
import { trackDiagramFoldLinesSwitched } from '../../analytics';
import { useSettingsStore } from '../../store/settingsStore';
import { SettingsCard, SettingsGroup, SettingsPage } from './SettingsPage';
import { SettingsToggleRow } from './SettingsToggleRow';

/** Settings ▸ Diagram Workspace. */
export function DiagramSettings() {
  const { t } = useTranslation();
  const drawsFoldLines = useSettingsStore((state) => state.diagramAutoFoldLines);
  const setDrawsFoldLines = useSettingsStore((state) => state.setDiagramAutoFoldLines);

  return (
    <SettingsPage>
      <SettingsGroup title={t('dialogs:settings.diagram.foldLines', 'Fold lines')}>
        <SettingsCard>
          <SettingsToggleRow
            label={t('dialogs:settings.diagram.autoFoldLines', 'Draw fold lines automatically')}
            description={t(
              'dialogs:settings.diagram.autoFoldLinesHint',
              'When you add a step, the folds that make it are drawn on the step before it as mountain and valley lines.'
            )}
            checked={drawsFoldLines === true}
            onChange={(on) => {
              setDrawsFoldLines(on);
              trackDiagramFoldLinesSwitched(on ? 'on' : 'off', 'settings');
            }}
          />
        </SettingsCard>
      </SettingsGroup>
    </SettingsPage>
  );
}
