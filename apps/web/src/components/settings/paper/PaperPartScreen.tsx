import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft } from 'lucide-react';
import { PaperHistoryButtons } from './PaperHistoryButtons';
import { PaperPartEditor } from './PaperPartEditor';
import { paperPartHeading } from './paperPartLabels';
import type { PaperPart } from './paperParts';
import type { LivePaperStyles } from './paperStyleHistory';
import { PaperTextButton } from './PaperTextButton';
import type { PaperStylesBinding } from './usePaperStyles';
import styles from './PaperPartScreen.module.css';

/**
 * A part of the style on a phone, in place of the list it was picked from: the way back over it,
 * right under the picture, and then its controls.
 */
export function PaperPartScreen({
  part,
  binding,
  live,
  onBack,
}: {
  part: PaperPart;
  binding: PaperStylesBinding;
  live: LivePaperStyles;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus({ preventScroll: true }), []);
  return (
    <section className={styles.screen} aria-label={paperPartHeading(t, part)}>
      <div className={styles.bar}>
        <span className={styles.back}>
          <PaperTextButton
            ref={back}
            icon={<ChevronLeft size={20} aria-hidden="true" />}
            onClick={onBack}
          >
            {t('common:back', 'Back')}
          </PaperTextButton>
        </span>
        <h2 className={styles.title}>{paperPartHeading(t, part)}</h2>
        <div className={styles.tools}>
          <PaperHistoryButtons
            undo={binding.undo}
            redo={binding.redo}
            canUndo={binding.canUndo}
            canRedo={binding.canRedo}
          />
        </div>
      </div>
      <PaperPartEditor key={part} part={part} live={live} edit={binding.edit} />
    </section>
  );
}
