/**
 * Shared preview/options dialog chrome, used by the exports and the step
 * import: a title bar over a preview, its options and a footer.
 * Keeps the established modal styles and responsive layout in one place.
 * The legacy global class names stay intact until the shared modal CSS migration.
 *
 * {@link PreviewDialog} is all of it, with one page. A dialog with a page for
 * each of the tabs in its title bar (`ExportWindow`) puts its pages in a
 * {@link PreviewDialogFrame}. The ones not on show are only out of sight, so
 * what was chosen, scrolled to and drawn there is still there on the way back.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';
import { useModalFullScreen } from './ModalFrame';
import { WorkspaceTab, WorkspaceTabStrip } from './WorkspaceTabStrip';
import { isTopmostDialog } from '../../keyboard/shortcutDispatcher';
import { useModalDialog } from './useModalDialog';
import styles from './PreviewDialog.module.css';

/** The inputs Enter commits: the ones typed into, not a switch or a colour swatch. */
const TEXT_ENTRY = new Set(['text', 'number', 'search', 'email', 'url', 'tel', 'password']);

/** What the page on show does for the dialog around it. */
interface PageVerbs {
  onClose: () => void;
  onSubmit: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
}

/** What is under way there: `working` can be ended, `busy` cannot. */
type PageWork = 'none' | 'working' | 'busy';

interface FrameOfPages {
  /** The page on show, as of its latest render. */
  setVerbs: (verbs: PageVerbs) => void;
  setWork: (work: PageWork) => void;
  /** The panel the chosen tab shows; null in a dialog with no tabs to choose between. */
  panel: { id: string; label: string } | null;
}

const PreviewDialogContext = createContext<FrameOfPages | null>(null);

export interface PreviewDialogTab {
  value: string;
  label: string;
  icon: ReactNode;
  /** A word that points it out, such as “New”. */
  badge?: string;
}

export interface PreviewDialogTabs {
  /** What the tabs are a choice of, for assistive tech. */
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Something is under way on the page on show, or is no more: until then no other tab can be chosen. */
  onHeldChange?: (held: boolean) => void;
  /** One alone is no choice: it is not shown, and the title stands by itself. */
  list: readonly PreviewDialogTab[];
}

interface PreviewDialogFrameProps {
  title: string;
  icon: ReactNode;
  /** Focus goes back here when the dialog closes, if it is still in the document. */
  returnFocus: HTMLElement | null;
}

interface PreviewDialogPageProps {
  onClose: () => void;
  /** Enter with the dialog focused, or the primary button: the form's submit. */
  onSubmit: () => void;
  /** A save is in flight: the dialog cannot be closed until it settles. */
  busy: boolean;
  /**
   * Something is being made that closing would end, such as a file being
   * written: a stray press beside the dialog does not close it, and no other
   * tab can be chosen.
   */
  working?: boolean;
  /**
   * The dialog's own keys: each key pressed while it is on top, before the
   * control it was aimed at. Wherever focus is, since focus can slip to the
   * page (a pressed button that goes) with the dialog still open.
   */
  onKeyDown?: (event: KeyboardEvent) => void;
  preview: ReactNode;
  options: ReactNode;
  footer: ReactNode;
}

export function PreviewDialog({
  title,
  icon,
  returnFocus,
  ...page
}: PreviewDialogFrameProps & PreviewDialogPageProps) {
  return (
    <PreviewDialogFrame title={title} icon={icon} returnFocus={returnFocus}>
      <PreviewDialogPage {...page} />
    </PreviewDialogFrame>
  );
}

/** The dialog around its pages: title bar, tabs, close button, focus and keys. One page is on show at a time. */
export function PreviewDialogFrame({
  title,
  icon,
  returnFocus,
  tabs,
  children,
}: PreviewDialogFrameProps & {
  tabs?: PreviewDialogTabs;
  /** A {@link PreviewDialogPage}, or one for each tab, of which the chosen one's is `active`. */
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const verbs = useRef<PageVerbs | null>(null);
  const setVerbs = useCallback((next: PageVerbs) => {
    verbs.current = next;
  }, []);
  const [work, setWork] = useState<PageWork>('none');
  const held = work !== 'none';
  const onHeldChange = tabs?.onHeldChange;
  useEffect(() => onHeldChange?.(held), [onHeldChange, held]);
  const closeRef = useRef(() => {});
  useEffect(() => {
    closeRef.current = () => {
      if (work !== 'busy') verbs.current?.onClose();
    };
  });
  // Into the dialog at once, so no key meant for it reaches the view behind
  // while its first preview builds; the caller moves it on from there.
  const { rootRef, documentRef, keepFocus } = useModalDialog(() => closeRef.current(), returnFocus);

  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (isTopmostDialog(rootRef.current)) verbs.current?.onKeyDown?.(event);
    };
    window.addEventListener('keydown', listen, true);
    return () => window.removeEventListener('keydown', listen, true);
  }, [rootRef]);

  // A tab chosen from the menu bar takes the page that had the focus out of
  // sight, and the focus with it.
  const tab = tabs?.value;
  useEffect(() => {
    const focused = document.activeElement;
    const inSight = rootRef.current?.contains(focused) && !focused?.closest('[hidden]');
    if (!inSight && isTopmostDialog(rootRef.current)) {
      documentRef.current?.focus({ preventScroll: true });
    }
  }, [tab, rootRef, documentRef]);

  const panelId = useId();
  const panelLabel = hasChoice(tabs)
    ? tabs.list.find(({ value }) => value === tab)?.label
    : undefined;
  const frame = useMemo<FrameOfPages>(
    () => ({
      setVerbs,
      setWork,
      panel: panelLabel === undefined ? null : { id: panelId, label: panelLabel },
    }),
    [setVerbs, panelId, panelLabel]
  );

  const close = (
    <IconButton
      size="sm"
      className={tabs && styles.close}
      aria-label={t('dialogs:common.closeNamed', 'Close {{name}}', { name: title })}
      disabled={work === 'busy'}
      onClick={() => closeRef.current()}
    >
      <X size={15} />
    </IconButton>
  );

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-shortcut-barrier=""
      className="simple-modal"
      onMouseDown={held ? undefined : () => closeRef.current()}
    >
      <div
        ref={documentRef}
        role="document"
        tabIndex={-1}
        className={`simple-modal__document simple-modal__document--export ${styles.surface}`}
        onMouseDown={(event) => event.stopPropagation()}
        onBlur={keepFocus}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.defaultPrevented) return;
          if (event.target === documentRef.current) {
            event.preventDefault();
            verbs.current?.onSubmit();
            return;
          }
          // A field takes Enter as "commit" and lets go of focus (NumberField
          // blurs itself); keep it in the dialog, where the next Enter exports.
          // Not the form's implicit submission: that would save the page before
          // the value just typed has reached it.
          if (event.target instanceof HTMLInputElement && TEXT_ENTRY.has(event.target.type)) {
            event.preventDefault();
            documentRef.current?.focus({ preventScroll: true });
          }
        }}
      >
        {tabs ? (
          <TabbedTitleBar
            title={title}
            icon={icon}
            tabs={tabs}
            panelId={panelId}
            held={held}
            close={close}
          />
        ) : (
          <header className="simple-modal__header">
            <span>
              {icon}
              {title}
            </span>
            {close}
          </header>
        )}
        <PreviewDialogContext.Provider value={frame}>{children}</PreviewDialogContext.Provider>
      </div>
    </div>
  );
}

/** One page of a dialog: a preview beside its options, over a footer. */
export function PreviewDialogPage({
  active = true,
  onClose,
  onSubmit,
  busy,
  working = false,
  onKeyDown,
  preview,
  options,
  footer,
}: PreviewDialogPageProps & {
  /** Whether this is the page on show: with tabs, whether its own is the chosen one. */
  active?: boolean;
}) {
  const { setVerbs, setWork, panel } = usePreviewDialogFrame();
  useLayoutEffect(() => {
    if (active) setVerbs({ onClose, onSubmit, onKeyDown });
  });
  const work: PageWork = busy ? 'busy' : working ? 'working' : 'none';
  useLayoutEffect(() => {
    if (active) setWork(work);
  }, [active, work, setWork]);

  const form = (
    <form
      className="simple-modal__body export-modal paper-export"
      // A NumberField holds itself to its range, and takes numbers between
      // its steps, which the browser would refuse to submit.
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {preview}
      <div className="export-modal__controls">{options}</div>
      <footer className="simple-modal__footer">{footer}</footer>
    </form>
  );
  if (!panel) return form;
  return (
    <div
      role="tabpanel"
      id={active ? panel.id : undefined}
      aria-label={active ? panel.label : undefined}
      hidden={!active}
      className={styles.panel}
    >
      {form}
    </div>
  );
}

function hasChoice(tabs: PreviewDialogTabs | undefined): tabs is PreviewDialogTabs {
  return tabs !== undefined && tabs.list.length > 1;
}

function usePreviewDialogFrame(): FrameOfPages {
  const frame = useContext(PreviewDialogContext);
  if (!frame) throw new Error('A PreviewDialogPage has no PreviewDialogFrame around it.');
  return frame;
}

/** The title bar with the tabs beside the title, or in a row of their own where the window is narrow. */
function TabbedTitleBar({
  title,
  icon,
  tabs,
  panelId,
  held,
  close,
}: {
  title: string;
  icon: ReactNode;
  tabs: PreviewDialogTabs;
  panelId: string;
  /** Something is under way on the page on show, which it cannot be left for. */
  held: boolean;
  close: ReactNode;
}) {
  const choice = hasChoice(tabs);
  const stacked = useModalFullScreen() && choice;
  return (
    <header className={styles.bar} data-stacked={stacked || undefined}>
      <span className={styles.title}>
        {icon}
        <span className={styles.words}>{title}</span>
      </span>
      {choice && (
        <WorkspaceTabStrip
          className={styles.tabs}
          label={tabs.label}
          value={tabs.value}
          onValueChange={tabs.onValueChange}
          // Arrowing past a tab must not start what its page does.
          activationMode="manual"
          embedded
          tone="peers"
          size="md"
          fill={stacked}
        >
          {tabs.list.map((tab) => {
            const chosen = tab.value === tabs.value;
            return (
              <WorkspaceTab
                key={tab.value}
                value={tab.value}
                title={tab.label}
                // Words alone where they share a phone's width, which four take up in some languages.
                icon={stacked ? undefined : tab.icon}
                badge={tab.badge}
                panelId={chosen ? panelId : undefined}
                disabled={held && !chosen}
              />
            );
          })}
        </WorkspaceTabStrip>
      )}
      {close}
    </header>
  );
}
