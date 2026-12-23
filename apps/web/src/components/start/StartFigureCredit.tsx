import { useTranslation } from 'react-i18next';
import { trackDesignerLink } from '../../analytics';
import { ExternalAnchor } from '../ui/ExternalAnchor';
import { DesignedBy } from './DesignedBy';
import { START_FIGURES, type StartFigureId, type StartFigureModel } from './startFigures';
import styles from './StartFigureCredit.module.css';

export interface StartFigureCreditProps {
  figure: StartFigureId;
  /** Whether the figure is there to be credited yet. */
  shown: boolean;
}

/** Whose design the start screen's figure is, and where they offer its diagram. */
export function StartFigureCredit({ figure, shown }: StartFigureCreditProps) {
  const { t } = useTranslation();
  const { designer, diagram }: StartFigureModel = START_FIGURES[figure];
  const onOpen = () => trackDesignerLink({ model: figure, surface: 'start-screen' });

  return (
    <div className={styles.credit} data-shown={shown || undefined}>
      <span>
        <DesignedBy designer={designer} linkClassName={styles.link} onOpen={onOpen} />
      </span>
      {diagram !== 'none' && (
        <ExternalAnchor className={styles.link} href={diagram.href} onClick={onOpen}>
          {t('common:startFigure.diagram', 'Get the diagram on {{site}}', { site: diagram.site })}
        </ExternalAnchor>
      )}
    </div>
  );
}
