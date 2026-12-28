import { DraftingCompass, FilePlus, FolderOpen, PenTool } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useIsPhoneLayout } from '../platform/phoneLayout';
import { DesktopDownloadButton } from './download/DesktopDownloadButton';
import { FestiveTrim, type FestiveTrimState } from './start/FestiveTrim';
import { StartFigure } from './start/StartFigure';
import type { StartFigureId } from './start/startFigures';

export interface StartScreenProps {
  /** The folded model beside the headline, or null where the visit has yet to pick one. */
  figure: StartFigureId | null;
  /** Whether the holiday decorations are up. */
  trim: FestiveTrimState;
  /** A start action is waiting on the editor to load; every action is held until it lands. */
  preparing: boolean;
  /** Why the last start action failed, shown in the status line. */
  errorMessage: string | null;
  /** The pointer or focus reached a start action: a cue to start loading the editor. */
  onIntent?: () => void;
  onCreateCreasePattern: () => void;
  onCreateDesign: () => void;
  onOpenFile: () => void;
  showWelcomeOnStartup: boolean;
  onToggleShowWelcomeOnStartup: (value: boolean) => void;
}

export function StartScreen({
  figure,
  trim,
  preparing,
  errorMessage,
  onIntent,
  onCreateCreasePattern,
  onCreateDesign,
  onOpenFile,
  showWelcomeOnStartup,
  onToggleShowWelcomeOnStartup,
}: StartScreenProps) {
  const { t } = useTranslation();
  // The same predicate the workspace toolbar's download icon uses, so "is this a
  // phone, for the purpose of not offering a desktop build" has one answer.
  // Deliberately not `useIsPhoneSurface`, which `WelcomeRoute` uses a few lines
  // up: that one asks whether the app should refuse to open here and exempts the
  // Tauri shell, and this control is already absent there.
  const phone = useIsPhoneLayout();
  const failed = !preparing && errorMessage !== null;
  const statusMessage = preparing
    ? t('dialogs:startScreen.preparing', 'Preparing the editor...')
    : failed
      ? errorMessage
      : t('dialogs:startScreen.chooseBegin', 'Choose how you want to begin.');

  return (
    // A div, not the page's `main`: the start screen is the first screenful of
    // the welcome page, which owns the landmark and the landing below it. The
    // labelled region inside is still the section.
    <div className="start-screen" aria-busy={preparing || undefined}>
      <FestiveTrim state={trim} />
      {/*
        In the corner of the screenful, not at the edge of the text: a sibling of
        `__content` rather than a row inside it, so the 1040px column the copy
        reads at does not push it hundreds of pixels in from the right on a wide
        window. Renders nothing in the desktop app, and being unwrapped is what
        makes that leave no gap behind.

        Absent on a phone, which cannot run any of the builds it offers — the
        same reason the workspace toolbar's download icon is. The landing page's
        own download call to action below is untouched: this is a corner control
        on the screenful somebody came here to start work from, and that one is
        the body of a section about installing the app.
      */}
      {!phone && (
        <DesktopDownloadButton
          className="start-screen__download"
          surface="start-screen"
          size="sm"
          variant="secondary"
        />
      )}
      <section className="start-screen__content" aria-labelledby="start-screen-title">
        <div className="start-screen__hero">
          <div className="start-screen__copy">
            {/* eslint-disable-next-line i18next/no-literal-string -- brand name, never translated */}
            <span className="start-screen__eyebrow">Ori Studio</span>
            <h1 id="start-screen-title">
              {t('dialogs:startScreen.title', 'Start a new origami workspace')}
            </h1>
            <p>
              {t(
                'dialogs:startScreen.description',
                'Begin with a crease pattern, open an existing file, or sketch the tree structure for a new design.'
              )}
            </p>
          </div>
          {/* Not `aria-hidden`: the figure carries a designer credit, and the
              decorative half marks itself hidden from inside. */}
          <div className="start-screen__preview">
            <div className="start-screen__preview-frame">
              {figure && <StartFigure figure={figure} />}
            </div>
          </div>
        </div>

        <div
          className="start-screen__actions"
          aria-label={t('dialogs:startScreen.startOptions', 'Start options')}
          onPointerEnter={onIntent}
          onPointerDown={onIntent}
          onFocus={onIntent}
        >
          <StartAction
            title={t('dialogs:startScreen.createCp.title', 'Create a CP')}
            description={t(
              'dialogs:startScreen.createCp.description',
              'Open a blank editable crease-pattern document with CP drawing tools ready.'
            )}
            icon={<PenTool size={20} />}
            disabled={preparing}
            onClick={onCreateCreasePattern}
          />
          <StartAction
            title={t('dialogs:startScreen.openFile.title', 'Open a file')}
            description={t(
              'dialogs:startScreen.openFile.description',
              'Open .osf projects or import .cp, .fold, .ori, .orh, .tmd, .tmd4, and .tmd5 files through the shared file workflow.'
            )}
            icon={<FolderOpen size={20} />}
            disabled={preparing}
            onClick={onOpenFile}
          />
          <StartAction
            title={t('dialogs:startScreen.createDesign.title', 'Create a design')}
            description={t(
              'dialogs:startScreen.createDesign.description',
              'Start from a blank tree, then optimize it and build a crease pattern.'
            )}
            icon={<DraftingCompass size={20} />}
            disabled={preparing}
            onClick={onCreateDesign}
          />
        </div>

        <div className="start-screen__footer">
          <div className="start-screen__status" data-error={failed || undefined}>
            <FilePlus size={14} />
            <span>{statusMessage}</span>
          </div>
          <label className="start-screen__startup-toggle">
            <input
              type="checkbox"
              checked={showWelcomeOnStartup}
              onChange={(event) => onToggleShowWelcomeOnStartup(event.target.checked)}
            />
            {t('dialogs:startScreen.showWelcomeOnStartup', 'Show welcome on startup')}
          </label>
        </div>
      </section>
    </div>
  );
}

interface StartActionProps {
  title: string;
  description: string;
  icon: ReactNode;
  disabled: boolean;
  onClick: () => void;
}

function StartAction({ title, description, icon, disabled, onClick }: StartActionProps) {
  return (
    <button type="button" className="start-action" disabled={disabled} onClick={onClick}>
      <span className="start-action__icon">{icon}</span>
      <span className="start-action__text">
        <span className="start-action__title">{title}</span>
        <span className="start-action__description">{description}</span>
      </span>
    </button>
  );
}
