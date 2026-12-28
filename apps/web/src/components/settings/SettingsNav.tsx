import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';
import { paperPresetRows, paperSlotChipLabel, paperSlotPreset } from '../../lib/paperPresetRows';
import { isCoarsePointerSurface } from '../../platform/pointerSurface';
import { useSettingsStore, type SettingsTab } from '../../store/settingsStore';
import { useThemeStore } from '../../store/themeStore';
import { SETTINGS_SECTIONS, settingsSectionLabel } from './settingsSections';
import styles from './SettingsNav.module.css';

/** What a section is set to now, where that is one thing with a name. */
function useSectionValues(): Partial<Record<SettingsTab, string>> {
  const { t } = useTranslation();
  const appearance = useThemeStore((state) => state.currentTheme.name);
  const paperStyle = useSettingsStore((state) => state.paperStyle);
  const slot = paperSlotPreset(paperStyle, 'display', paperPresetRows(paperStyle.presets));
  return { appearance, paper: paperSlotChipLabel(t, slot, { fromDisplay: false }) };
}

/**
 * The sections of Settings: beside the open one, or on a phone the whole screen, with what each
 * is set to. The keyboard starts on `current`: the open one, or the one a phone just left. Not where
 * a finger opened it: Safari would draw a keyboard's ring there.
 */
export function SettingsNav({
  current,
  list,
  onPick,
}: {
  current: SettingsTab | null;
  /** On a phone: rows across the screen, none of them open. */
  list: boolean;
  onPick: (section: SettingsTab) => void;
}) {
  const { t } = useTranslation();
  const values = useSectionValues();
  const start = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isCoarsePointerSurface()) start.current?.focus({ preventScroll: true });
  }, []);

  return (
    <nav
      className={styles.nav}
      data-list={list || undefined}
      aria-label={t('dialogs:settings.sections', 'Settings sections')}
    >
      {SETTINGS_SECTIONS.map(({ id, icon: Icon }) => {
        const label = settingsSectionLabel(t, id);
        const isCurrent = id === current;
        return (
          <button
            key={id}
            ref={isCurrent ? start : undefined}
            type="button"
            className={styles.section}
            aria-current={isCurrent && !list ? 'page' : undefined}
            // The name, where the window is too narrow for it: the icon stands alone there.
            title={list ? undefined : label}
            onClick={() => onPick(id)}
          >
            <Icon size={list ? 20 : 16} aria-hidden="true" />
            <span className={styles.name}>{label}</span>
            {list && (
              <>
                <span className={styles.value}>{values[id]}</span>
                <ChevronRight size={16} aria-hidden="true" />
              </>
            )}
          </button>
        );
      })}
    </nav>
  );
}
