import { useCallback, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { PaperStylePartSource } from '../../../analytics';
import type { PaperPresetRow } from '../../../lib/paperPresetRows';
import type { FileService } from '../../../platform/fileService';
import { useSettingsEscape, useSettingsOwnBack } from '../settingsSection';
import { PaperExportsChoice } from './PaperExportsChoice';
import { PaperInspector } from './PaperInspector';
import type { PaperPart } from './paperParts';
import { PaperPartScreen } from './PaperPartScreen';
import { PaperPictureTabs, PaperPictureTiles } from './PaperPictureTiles';
import type { PaperStyleHistory } from './paperStyleHistory';
import { PaperStyleList } from './PaperStyleList';
import { usePaperParts } from './usePaperParts';
import { usePaperStyles } from './usePaperStyles';
import styles from './PaperSettings.module.css';

/**
 * Settings ▸ Paper: the paper styles, the one on screen in pictures of everything it is used for,
 * and beside them its parts to change. On a phone one picture stays put, and everything else is
 * in one scroll under it.
 */
export function PaperSettings({
  history,
  phone,
  fileService,
}: {
  history: PaperStyleHistory;
  phone: boolean;
  /** The app's own unless a test has one. */
  fileService?: FileService;
}) {
  const { t } = useTranslation();
  const binding = usePaperStyles(history, fileService);
  const parts = usePaperParts(binding.style);
  const { open } = parts;

  const root = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);

  /** What to do once the change that asks for it is on the page. */
  const then = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const action = then.current;
    then.current = null;
    action?.();
  });

  const nameStarts = useRef(false);
  const nameTakesFocus = useCallback(() => {
    const starts = nameStarts.current;
    nameStarts.current = false;
    return starts;
  }, []);

  /** Where the list was on a phone when a part took its place. */
  const listAt = useRef(0);
  const focusPart = (part: PaperPart | null) =>
    root.current
      ?.querySelector<HTMLElement>(`[data-paper-part="${part}"]`)
      ?.focus({ preventScroll: true });

  const show = (part: PaperPart, from: PaperStylePartSource) => {
    if (phone && !open) {
      listAt.current = scroll.current?.scrollTop ?? 0;
      then.current = () => scroll.current?.scrollTo({ top: 0 });
    }
    parts.show(part, from);
  };
  const close = () => {
    then.current = () => {
      if (scroll.current) scroll.current.scrollTop = listAt.current;
      focusPart(open);
    };
    parts.close();
  };

  const focusCardInUse = (options?: FocusOptions) =>
    strip.current?.querySelector<HTMLElement>('[data-in-use] > button')?.focus(options);
  /** A style that was just made is the first of them, and on screen. */
  const made = () => {
    then.current = () => {
      strip.current?.scrollTo({ left: 0 });
      scroll.current?.scrollTo({ top: 0 });
      if (phone) focusCardInUse({ preventScroll: true });
    };
    if (phone) return;
    // Ready to be named, and to be given its colour.
    nameStarts.current = true;
    parts.show('front');
  };
  const duplicate = (row: PaperPresetRow) => {
    binding.duplicate(row);
    made();
  };
  const remove = (row: PaperPresetRow) => {
    parts.close();
    // What the keyboard was on is gone, or is another style's.
    then.current = focusCardInUse;
    binding.remove(row);
  };

  useSettingsOwnBack(phone && open !== null);
  useSettingsEscape(() => {
    if (open) close();
    else if (parts.enlarged) parts.setEnlarged(null);
    else return false;
    return true;
  });

  const pictures = {
    style: binding.style,
    lit: parts.lit,
    onPoint: parts.point,
    onPick: (part: PaperPart) => show(part, 'picture'),
  };
  const list = (
    <PaperStyleList
      binding={binding}
      phone={phone}
      strip={strip}
      onUse={binding.use}
      onAdd={() => {
        binding.add();
        made();
      }}
      onDuplicate={duplicate}
      onDelete={remove}
      onImport={() =>
        void binding.importFile().then((imported) => {
          if (imported) strip.current?.scrollTo({ left: 0 });
        })
      }
    />
  );
  const inspector = (
    <PaperInspector
      binding={binding}
      parts={parts}
      phone={phone}
      nameTakesFocus={nameTakesFocus}
      onToggle={(part) => (part === open ? close() : show(part, 'row'))}
      onDuplicate={duplicate}
      onDelete={remove}
    />
  );

  if (phone) {
    return (
      <div ref={root} className={styles.paper} data-phone="">
        <PaperPictureTabs view={parts.view} onView={parts.setView} {...pictures} />
        <div ref={scroll} className={styles.scroll}>
          {open ? (
            <PaperPartScreen part={open} binding={binding} onBack={close} />
          ) : (
            <>
              {list}
              {inspector}
              <div className={styles.exports}>
                <PaperExportsChoice {...binding} />
              </div>
            </>
          )}
        </div>
      </div>
    );
  }
  return (
    <div ref={root} className={styles.paper}>
      <div className={styles.stage}>
        {list}
        <PaperPictureTiles enlarged={parts.enlarged} onEnlarge={parts.setEnlarged} {...pictures} />
      </div>
      <section
        className={styles.sidebar}
        aria-label={t('dialogs:settings.paper.styles.inspector', 'The style in use')}
      >
        {inspector}
      </section>
    </div>
  );
}
