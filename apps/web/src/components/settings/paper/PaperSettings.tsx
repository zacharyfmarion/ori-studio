import { useCallback, useLayoutEffect, useRef, type FocusEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { PaperStylePartSource } from '../../../analytics';
import { useEventCallback } from '../../../hooks/useEventCallback';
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
 * A field that takes the keyboard, away from the end of the scroll: the screen's keyboard comes up
 * to there, and Safari leaves a field that is half past it as it is.
 */
const bringClear = (event: FocusEvent<HTMLElement>) => {
  if (event.target.matches('input[type="text"], input[type="number"]')) {
    event.target.scrollIntoView?.({ block: 'nearest' });
  }
};

/**
 * Settings ▸ Paper: the paper styles, the one on screen in pictures of everything it is used for,
 * and beside them its parts to change. On a phone one picture stays put, and everything else is
 * in one scroll under it.
 *
 * A drag changes the style at every move, and is held in the `history` until it rests. Nothing here
 * follows it but the few things that draw what it changes (`usePaperStyleOnScreen`).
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
  const parts = usePaperParts(history);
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

  const partButton = (part: PaperPart) =>
    root.current?.querySelector<HTMLElement>(`[data-paper-part="${part}"]`);
  /** How far down the phone's list a part's button is. */
  const downList = (part: PaperPart) => {
    const [button, start] = [partButton(part), scroll.current?.firstElementChild];
    return button && start
      ? button.getBoundingClientRect().top - start.getBoundingClientRect().top
      : 0;
  };
  /**
   * How far past that the list was scrolled when the part took its place. Not where the list was:
   * an edit to a built-in makes a copy, whose name takes more room over the list.
   */
  const past = useRef(0);

  const show = (part: PaperPart, from: PaperStylePartSource) => {
    if (phone) {
      if (!open) past.current = (scroll.current?.scrollTop ?? 0) - downList(part);
      then.current = () => scroll.current?.scrollTo({ top: 0 });
    }
    parts.show(part, from);
  };
  const close = () => {
    then.current = () => {
      if (!open) return;
      if (scroll.current) scroll.current.scrollTop = past.current + downList(open);
      partButton(open)?.focus({ preventScroll: true });
    };
    parts.close();
  };
  const toggle = useEventCallback((part: PaperPart) =>
    part === open ? close() : show(part, 'row')
  );
  const pick = useEventCallback((part: PaperPart) => show(part, 'picture'));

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
  const add = useEventCallback(() => {
    binding.add();
    made();
  });
  const duplicate = useEventCallback((row: PaperPresetRow) => {
    binding.duplicate(row);
    made();
  });
  const remove = useEventCallback((row: PaperPresetRow) => {
    parts.close();
    // What the keyboard was on is gone, or is another style's.
    then.current = focusCardInUse;
    binding.remove(row);
  });
  const importFile = useEventCallback(async () => {
    if (await binding.importFile()) strip.current?.scrollTo({ left: 0 });
  });

  useSettingsOwnBack(phone && open !== null);
  useSettingsEscape(() => {
    if (open) close();
    else if (parts.enlarged) parts.setEnlarged(null);
    else return false;
    return true;
  });

  const pictures = {
    live: history,
    pointed: parts.pointed,
    onPoint: parts.point,
    onPick: pick,
  };
  const list = (
    <PaperStyleList
      binding={binding}
      live={history}
      phone={phone}
      strip={strip}
      onAdd={add}
      onDuplicate={duplicate}
      onDelete={remove}
      onImport={importFile}
    />
  );
  const inspector = (
    <PaperInspector
      binding={binding}
      live={history}
      open={phone ? null : open}
      phone={phone}
      nameTakesFocus={nameTakesFocus}
      onToggle={toggle}
      onPoint={parts.point}
      onDuplicate={duplicate}
      onDelete={remove}
    />
  );

  if (phone) {
    return (
      <div ref={root} className={styles.paper} data-phone="">
        <PaperPictureTabs view={parts.view} onView={parts.setView} {...pictures} />
        {/* A tap on a button puts the keyboard here in Safari, whose buttons take none. Without
            that it draws a ring around whatever the next screen puts the keyboard on. */}
        <div ref={scroll} className={styles.scroll} tabIndex={-1} onFocus={bringClear}>
          {open ? (
            <PaperPartScreen part={open} binding={binding} live={history} onBack={close} />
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
