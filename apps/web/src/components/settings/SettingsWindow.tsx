import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Settings } from 'lucide-react';
import { useSettingsSectionViewedEvent } from '../../analytics';
import type { SettingsTab } from '../../store/settingsStore';
import { ModalFrame, useModalFullScreen } from '../ui/ModalFrame';
import { dialogOpener } from '../ui/useModalDialog';
import { AppearanceSettings } from './AppearanceSettings';
import { DiagramSettings } from './DiagramSettings';
import { EditSettings } from './EditSettings';
import { GeneralSettings } from './GeneralSettings';
import { PaperSection, preloadPaperSettings } from './PaperSection';
import { paperStyleHistory } from './paper/paperStyleHistory';
import { SettingsNav } from './SettingsNav';
import { SettingsSectionContext, type SettingsSectionHost } from './settingsSection';
import { SETTINGS_SECTIONS, settingsSectionLabel } from './settingsSections';
import { ShortcutSettings } from './ShortcutSettings';
import styles from './SettingsWindow.module.css';

const SECTIONS: Record<Exclude<SettingsTab, 'paper'>, () => ReactElement> = {
  general: GeneralSettings,
  appearance: AppearanceSettings,
  shortcuts: ShortcutSettings,
  workspace: EditSettings,
  diagram: DiagramSettings,
};

/**
 * Settings, open: its sections down the side and the one on show beside them. On a phone each is
 * the whole screen: the list first, a section when it is pressed, and Back in the bar.
 */
export function SettingsWindow({
  openAt,
  onClose,
}: {
  /** The section something asked for. Without one the first opens, or on a phone the list. */
  openAt: SettingsTab | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const phone = useModalFullScreen('window');
  const [picked, setPicked] = useState(openAt);
  const section = picked ?? (phone ? null : SETTINGS_SECTIONS[0].id);
  /** The section a phone went back from: where the keyboard starts on the list. */
  const [left, setLeft] = useState<SettingsTab | null>(null);
  const [ownBack, setOwnBack] = useState(false);
  const [returnFocus] = useState(() => (typeof document === 'undefined' ? null : dialogOpener()));
  /** What was changed in the paper styles while Settings has been open, whichever section is. */
  const [history] = useState(paperStyleHistory);

  useEffect(preloadPaperSettings, []);

  const escapeFirst = useRef<(() => boolean) | null>(null);
  const host = useMemo<SettingsSectionHost>(
    () => ({
      claimEscape: (first) => {
        escapeFirst.current = first;
        return () => {
          if (escapeFirst.current === first) escapeFirst.current = null;
        };
      },
      setOwnBack,
    }),
    []
  );

  const back = () => {
    setLeft(section);
    setPicked(null);
  };

  const title = t('dialogs:settings.title', 'Settings');
  const showsList = section === null;

  return (
    <ModalFrame
      title={title}
      heading={phone && section ? settingsSectionLabel(t, section) : title}
      icon={<Settings size={16} />}
      back={
        phone && section && !ownBack
          ? { label: t('dialogs:settings.back', 'All settings'), onBack: back }
          : undefined
      }
      size="window"
      layout="fill"
      onClose={onClose}
      onEscape={() => {
        if (!escapeFirst.current?.()) onClose();
      }}
      returnFocus={returnFocus}
      history={section === 'paper' ? history : undefined}
    >
      <div className={styles.window} data-phone={phone || undefined}>
        {(showsList || !phone) && (
          <SettingsNav
            key={phone ? 'list' : 'side'}
            current={section ?? left}
            list={phone}
            onPick={setPicked}
          />
        )}
        {section && (
          <SettingsSectionContext.Provider value={host}>
            <OpenSection key={section} section={section} takesFocus={phone}>
              {section === 'paper' ? (
                <PaperSection history={history} phone={phone} />
              ) : (
                <Section section={section} />
              )}
            </OpenSection>
          </SettingsSectionContext.Provider>
        )}
      </div>
    </ModalFrame>
  );
}

function Section({ section }: { section: Exclude<SettingsTab, 'paper'> }) {
  const Component = SECTIONS[section];
  return <Component />;
}

/** The section on show. */
function OpenSection({
  section,
  takesFocus,
  children,
}: {
  section: SettingsTab;
  /** On a phone the row that opened it is gone; elsewhere its row in the sidebar keeps the keyboard. */
  takesFocus: boolean;
  children: ReactElement;
}) {
  const { t } = useTranslation();
  const root = useRef<HTMLElement>(null);
  useSettingsSectionViewedEvent(section);
  useEffect(() => {
    if (takesFocus) root.current?.focus({ preventScroll: true });
  }, [takesFocus]);
  return (
    <section
      ref={root}
      tabIndex={-1}
      className={styles.section}
      aria-label={settingsSectionLabel(t, section)}
      data-settings-section={section}
    >
      {children}
    </section>
  );
}
