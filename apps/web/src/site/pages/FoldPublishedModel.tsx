import { ArrowRight } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { type DesignerLinkModel, track } from '../../analytics';
import { LANDING_FIGURE_SIZES, LandingFigure } from '../../components/landing/LandingFigure';
import { ExternalLink } from '../ExternalLink';
import { DIAGRAMS_PAGE, pagePath } from '../sitePages';
import { useSitePage } from '../useSitePage';
import { TREE_CARD } from './foldPageFigures';
import styles from './FoldPublishedModel.module.css';

const MODEL_ID: DesignerLinkModel = 'christmas-tree-card';

/**
 * A sequence that became a diagram people fold from, read left to right: the Christmas
 * Tree Card on the last step of its sequence in the Fold workspace, then the first page
 * of the diagram its designer made of it. Over the pair, whose model it is and where they
 * offer the diagram; under each picture, what it is and which workspace made it.
 *
 * Shown with the designer's leave, which was for these pictures: the model's file is not
 * in the repo, and its steps are not played here as the hero's are.
 */
export function FoldPublishedModel() {
  const { t } = useTranslation();
  const { locale } = useSitePage();
  const titleId = useId();
  const { model, designer, url, window, page } = TREE_CARD;

  return (
    <article className={styles.published} aria-labelledby={titleId}>
      <header className={styles.head}>
        <div>
          <h3 id={titleId}>{model}</h3>
          <dl className={styles.by}>
            <div>
              <dt>{t('site:fold.card.by', 'Designer and diagrammer')}</dt>
              <dd>{designer}</dd>
            </div>
          </dl>
        </div>
        <ExternalLink
          className={styles.link}
          href={url}
          onClick={() => track('designer link opened', { model: MODEL_ID })}
        >
          {t('site:fold.card.link', 'Get the diagram on Ko-fi')}
        </ExternalLink>
      </header>

      <div className={styles.stages}>
        <div className={styles.window}>
          <LandingFigure
            name={window}
            sizes={LANDING_FIGURE_SIZES.column}
            alt={t(
              'site:fold.card.windowAlt',
              'The Fold workspace on the last step of the Christmas Tree Card: the end of its strip of steps, the folded card with a green tree on its front, and the crease pattern the sequence made.'
            )}
          />
        </div>
        <dl className={styles.fact} data-of="sequence">
          <div>
            <dt>{t('site:fold.card.sequence', 'Folding sequence')}</dt>
            <dd>{t('site:fold.card.sequenceSteps', '56 steps')}</dd>
            <dd className={styles.made}>
              {t('site:fold.card.sequenceIn', 'Made in the Fold workspace')}
            </dd>
          </div>
        </dl>

        <ArrowRight className={styles.then} size={20} aria-hidden="true" />

        {/* The page lies on a mat, as the diagrams page lays its examples: the top of it, the rest off the mat. */}
        <div className={styles.sheet}>
          <img
            src={page.src}
            alt={t(
              'site:fold.card.pageAlt',
              'The first page of the Christmas Tree Card’s diagram: a red title band, the designer’s name, the finished card standing over its crease pattern, and the first steps, each with its arrow and instruction.'
            )}
            width={page.width}
            height={page.height}
            loading="lazy"
            decoding="async"
          />
        </div>
        <dl className={styles.fact} data-of="diagram">
          <div>
            <dt>{t('site:fold.card.diagram', 'Diagram')}</dt>
            <dd>{t('site:fold.card.diagramSteps', '59 steps on 11 pages')}</dd>
            <dd className={styles.made}>
              <Link className={styles.onward} to={pagePath(DIAGRAMS_PAGE, locale)}>
                {t('site:fold.card.diagramIn', 'Finished in the Diagram workspace')}
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </dd>
          </div>
        </dl>
      </div>
    </article>
  );
}
