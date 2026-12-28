import { useSettingsStore } from '../store/settingsStore';
import { SETTINGS_SECTIONS } from './settings/settingsSections';
import { SettingsWindow } from './settings/SettingsWindow';

/** Settings, while it is open. */
export function SettingsModal() {
  const isOpen = useSettingsStore((state) => state.isSettingsOpen);
  const initialTab = useSettingsStore((state) => state.settingsInitialTab);
  const closeSettings = useSettingsStore((state) => state.closeSettings);

  if (!isOpen) return null;

  const openAt = SETTINGS_SECTIONS.find((section) => section.id === initialTab)?.id ?? null;
  // Keyed, so that asking for a section while Settings is open goes to it.
  return <SettingsWindow key={openAt ?? 'first'} openAt={openAt} onClose={closeSettings} />;
}
