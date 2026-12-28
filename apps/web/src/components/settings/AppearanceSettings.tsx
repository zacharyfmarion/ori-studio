import { useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { detectSystemLocale, SUPPORTED_LOCALES, SYSTEM_LOCALE } from '../../i18n/locales';
import { useLocaleStore } from '../../store/localeStore';
import { useThemeStore } from '../../store/themeStore';
import type { TreeMakerTheme } from '../../themes';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/Select';
import { SettingsCard, SettingsGroup, SettingsPage } from './SettingsPage';
import { SettingsRow } from './SettingsRow';
import { ThemeCard } from './ThemeCard';
import styles from './AppearanceSettings.module.css';

function LanguageGroup() {
  const { t } = useTranslation();
  const labelId = useId();
  const preference = useLocaleStore((state) => state.preference);
  const setLocale = useLocaleStore((state) => state.setLocale);
  const title = t('dialogs:settings.language.title', 'Language');

  // Annotate "System default" with the language it currently resolves to.
  const detected = detectSystemLocale();
  const detectedName = SUPPORTED_LOCALES.find((l) => l.code === detected)?.nativeName ?? detected;

  return (
    <SettingsGroup title={title}>
      <SettingsCard>
        <SettingsRow label={title} labelId={labelId}>
          <div className={styles.language}>
            <Select value={preference} onValueChange={setLocale}>
              <SelectTrigger aria-labelledby={labelId}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SYSTEM_LOCALE}>
                  {t('dialogs:settings.language.system', 'System default')} — {detectedName}
                </SelectItem>
                {SUPPORTED_LOCALES.map((option) => (
                  <SelectItem key={option.code} value={option.code}>
                    {option.nativeName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </SettingsRow>
      </SettingsCard>
    </SettingsGroup>
  );
}

/** Settings ▸ Appearance: the language, and the theme. */
export function AppearanceSettings() {
  const { t } = useTranslation();
  const currentTheme = useThemeStore((state) => state.currentTheme);
  const presetThemes = useThemeStore((state) => state.presetThemes);
  const setTheme = useThemeStore((state) => state.setTheme);

  const themeCategories = useMemo(() => {
    const grouped = presetThemes.reduce<Record<TreeMakerTheme['type'], TreeMakerTheme[]>>(
      (acc, theme) => {
        acc[theme.type].push(theme);
        return acc;
      },
      { dark: [], light: [] }
    );
    return [
      { key: 'dark', label: t('dialogs:settings.appearance.dark', 'Dark'), themes: grouped.dark },
      {
        key: 'light',
        label: t('dialogs:settings.appearance.light', 'Light'),
        themes: grouped.light,
      },
    ].filter((category) => category.themes.length > 0);
  }, [presetThemes, t]);

  return (
    <SettingsPage wide>
      <LanguageGroup />
      {themeCategories.map((category) => (
        <SettingsGroup key={category.key} title={category.label}>
          <div className={styles.themes}>
            {category.themes.map((theme) => (
              <ThemeCard
                key={theme.name}
                theme={theme}
                selected={currentTheme.name === theme.name}
                onSelect={() => setTheme(theme)}
              />
            ))}
          </div>
        </SettingsGroup>
      ))}
    </SettingsPage>
  );
}
