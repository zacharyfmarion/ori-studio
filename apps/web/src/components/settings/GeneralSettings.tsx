import { useTranslation } from 'react-i18next';
import { RotateCcw } from 'lucide-react';
import { useAnalytics } from '../../analytics';
import { requestConfirmation } from '../../store/commandDialogStore';
import { useLayoutStore } from '../../store/layoutStore';
import { useSettingsStore } from '../../store/settingsStore';
import { Button } from '../ui/Button';
import { ModelsSection } from './ModelsSection';
import { SettingsCard, SettingsGroup, SettingsPage } from './SettingsPage';
import { SettingsRow } from './SettingsRow';
import { SettingsToggleRow } from './SettingsToggleRow';
import { UpdatesSection } from './UpdatesSection';

/** Puts the panes of the workspace that is open back where they were: any workspace's, so in General. */
function LayoutGroup() {
  const { t } = useTranslation();
  const resetLayout = useLayoutStore((state) => state.resetLayout);
  const reset = async () => {
    const confirmed = await requestConfirmation({
      title: t('dialogs:settings.workspace.resetTitle', 'Reset Workspace Layout'),
      message: t(
        'dialogs:settings.workspace.resetMessage',
        'Restore the default layout for the current workspace?'
      ),
      confirmLabel: t('dialogs:common.reset', 'Reset'),
      tone: 'danger',
    });
    if (confirmed) resetLayout();
  };

  return (
    <SettingsGroup title={t('dialogs:settings.workspace.layout', 'Layout')}>
      <SettingsCard>
        <SettingsRow
          label={t('dialogs:settings.workspace.workspaceLayout', 'Workspace layout')}
          stacked
        >
          <Button size="md" variant="secondary" onClick={() => void reset()}>
            <RotateCcw size={14} aria-hidden="true" />
            {t('dialogs:settings.workspace.resetButton', 'Reset Workspace Layout')}
          </Button>
        </SettingsRow>
      </SettingsCard>
    </SettingsGroup>
  );
}

/**
 * Settings ▸ General: how the application behaves — as distinct from how one of its workspaces
 * does, which is that workspace's section.
 *
 * Updates renders nothing off the desktop build.
 */
export function GeneralSettings() {
  const { t } = useTranslation();
  const showWelcomeOnStartup = useSettingsStore((state) => state.showWelcomeOnStartup);
  const setShowWelcomeOnStartup = useSettingsStore((state) => state.setShowWelcomeOnStartup);
  const analyticsEnabled = useSettingsStore((state) => state.analyticsEnabled);
  const setAnalyticsEnabled = useSettingsStore((state) => state.setAnalyticsEnabled);
  const analytics = useAnalytics();

  return (
    <SettingsPage>
      <SettingsGroup title={t('dialogs:settings.general.startup', 'Startup')}>
        <SettingsCard>
          <SettingsToggleRow
            label={t('dialogs:settings.general.showWelcome', 'Show welcome screen on startup')}
            checked={showWelcomeOnStartup}
            onChange={setShowWelcomeOnStartup}
          />
        </SettingsCard>
      </SettingsGroup>
      <LayoutGroup />
      <UpdatesSection />
      <ModelsSection />
      <SettingsGroup title={t('dialogs:settings.general.privacy', 'Privacy')}>
        <SettingsCard>
          <SettingsToggleRow
            label={t(
              'dialogs:settings.general.analytics',
              'Send anonymous usage analytics and crash reports to help improve Ori Studio'
            )}
            checked={analyticsEnabled}
            onChange={(enabled) => {
              // Persist the preference, then apply it to the analytics client:
              // opt in/out, (re)identify or reset, and record the change itself.
              // Crash reporting rides the same switch, but needs no call here —
              // `MonitoringRuntimeProvider` reacts to the store value directly.
              setAnalyticsEnabled(enabled);
              analytics.setAnalyticsEnabled(enabled, { capturePreferenceChange: true });
            }}
          />
        </SettingsCard>
      </SettingsGroup>
    </SettingsPage>
  );
}
