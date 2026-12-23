import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Bird, BookOpen, CirclePlay } from 'lucide-react';
import { trackDiagramTutorialOpened } from '../../analytics';
import { DIAGRAM_TUTORIAL_URL } from '../../diagram/example/diagramTutorial';
import { useOpenDiagramExample } from '../../diagram/example/useOpenDiagramExample';
import { Button, ButtonLink } from '../ui/Button';
import { externalAnchorProps } from '../ui/ExternalAnchor';
import styles from './DiagramEmptyState.module.css';

/**
 * A diagram with no steps yet: what one is, and its first step to begin, which
 * is the extra step's card (`children`), with every way in on it. The diagram
 * itself comes into being as that step is given something, never on open.
 *
 * Under it, for someone new to diagrams, a finished one to open — the example
 * crane, opened as any file is — and the video walkthrough.
 */
export function DiagramEmptyState({
  dropTarget,
  children,
}: {
  /** Pictures are being dragged over it, off the first step's card. */
  dropTarget: boolean;
  /** The Steps grid, holding the first step alone; none on a diagram that cannot change. */
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const example = useOpenDiagramExample();
  return (
    <div className={styles.state} data-drop-target={dropTarget || undefined}>
      <div className={styles.icon} aria-hidden="true">
        <BookOpen size={22} />
      </div>
      <h2 className={styles.title}>{t('panels:diagram.empty.title', 'Start a diagram')}</h2>
      <p className={styles.message}>
        {t(
          'panels:diagram.empty.message',
          'A diagram is your folding sequence, one step at a time. Give the first step a picture and an instruction, or import crease patterns, pictures or a Defox project.'
        )}
      </p>
      {children && <div className={styles.first}>{children}</div>}
      <div className={styles.learn}>
        <p className={styles.learnLabel}>{t('panels:diagram.empty.learn', 'New to diagrams?')}</p>
        <div className={styles.actions}>
          {/* Not read-only's to refuse: it opens another file, as File › Open does. */}
          <Button variant="ghost" disabled={example.opening} onClick={example.open}>
            <Bird size={15} aria-hidden="true" />
            {example.opening
              ? t('panels:diagram.empty.openingExample', 'Opening the example…')
              : t('panels:diagram.empty.openExample', 'Open the example crane')}
          </Button>
          <ButtonLink
            variant="ghost"
            {...externalAnchorProps(DIAGRAM_TUTORIAL_URL, () => trackDiagramTutorialOpened())}
          >
            <CirclePlay size={15} aria-hidden="true" />
            {t('panels:diagram.empty.tutorial', 'Watch the walkthrough')}
            <ArrowUpRight size={13} aria-hidden="true" />
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
