import { ArrowDown, ArrowRight, ArrowUpRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ANALYTICS_EVENTS, track } from '../../analytics';
import { LandingFigure } from '../../components/landing/LandingFigure';
import { buttonClassName } from '../../components/ui/Button';
import { DIAGRAM_PATH } from '../../routing/paths';
import { SiteLayout } from '../SiteLayout';
import { DOWNLOAD_PAGE, pagePath } from '../sitePages';
import { useSitePage } from '../useSitePage';
import styles from './DiagramsPage.module.css';

const SAMPLE_DIR = '/diagram-samples/';

function DiagramSamples() {
  const { t } = useTranslation();
  const samples = [
    {
      id: 'boat', steps: 12, pages: 2,
      title: t('site:diagrams.boat', 'Paper boat'),
      detail: t('site:diagrams.boatDetail', 'A rectangle opens into a boat with one last pull.'),
    },
    {
      id: 'box', steps: 10, pages: 2,
      title: t('site:diagrams.box', 'Origami box'),
      detail: t('site:diagrams.boxDetail', 'Flat folds establish the base. Angled views show how the walls stand up.'),
    },
    {
      id: 'crane', steps: 28, pages: 4,
      title: t('site:diagrams.crane', 'Traditional crane'),
      detail: t('site:diagrams.craneDetail', 'Follow the reverse folds that shape the neck, tail and beak.'),
    },
    {
      id: 'star-garland', steps: 29, pages: 4,
      title: t('site:diagrams.star', 'Star Garland'),
      detail: t('site:diagrams.starDetail', 'A pentagonal crease pattern shows how to diagram non-square paper.'),
    },
    {
      id: 'kawasaki-rose-in-progress', steps: 17, pages: 3,
      title: t('site:diagrams.rose', 'Kawasaki Rose'),
      detail: t('site:diagrams.roseDetail', 'Work in progress. See the rose collapse from above and from the side in 3D.'),
    },
  ] as const;

  return (
    <section id="examples" aria-labelledby="examples-title" className={styles.section}>
      <h2 id="examples-title">{t('site:diagrams.examples', 'Printable diagram examples')}</h2>
      <ul className={styles.gallery}>
        {samples.map(({ id, steps, pages, title, detail }) => (
          <li key={id}>
            <a
              className={styles.sample}
              href={SAMPLE_DIR + id + '.pdf'}
              type="application/pdf"
              hrefLang="en"
              onClick={() => track(ANALYTICS_EVENTS.diagramSampleOpened, { sample: id })}
            >
              <div className={styles.preview} data-model={id}>
                <img src={SAMPLE_DIR + id + '-preview.webp'} alt="" width="640" height="906" loading="lazy" />
              </div>
              <div className={styles.sampleHeading}>
                <h3>{title}</h3>
                <ArrowUpRight size={19} aria-hidden="true" />
              </div>
              <span className={styles.metadata}>
                {t('site:diagrams.fileDetails', '{{steps}} steps · {{pages}} pages · PDF', { steps, pages })}
              </span>
              <p>{detail}</p>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DiagramsPage() {
  const { t } = useTranslation();
  const { locale } = useSitePage();
  return (
    <SiteLayout>
      <article className={styles.page}>
        <header className={styles.hero}>
          <div className={styles.intro}>
            <h1>{t('site:diagrams.title', 'Create origami diagrams')}</h1>
            <p>
              {t(
                'site:diagrams.lead',
                'Start with a crease pattern or a folding sequence. Ori Studio draws each step from your model. Choose the view, add arrows and captions, then export a printable PDF.'
              )}
            </p>
            <div className={styles.actions}>
              <Link className={buttonClassName({ variant: 'primary', size: 'lg' })} to={DIAGRAM_PATH}>
                {t('site:diagrams.open', 'Open the diagram editor')} <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <a href="#examples" className={styles.textLink}>
                {t('site:diagrams.browse', 'Browse examples')} <ArrowDown size={14} aria-hidden="true" />
              </a>
            </div>
            <p className={styles.availability}>
              {t('site:diagrams.free', 'Free in your browser.')}{' '}
              <Link to={pagePath(DOWNLOAD_PAGE, locale)}>
                {t('site:diagrams.desktop', 'Also available on desktop.')}
              </Link>
            </p>
          </div>
          <figure className={styles.plate}>
            <div className={styles.drawing}>
              <img
                src={SAMPLE_DIR + 'folded-crane.webp'}
                width="920"
                height="848"
                alt={t('site:diagrams.craneAlt', 'The final diagram step shows a pink paper crane with its wings open.')}
              />
            </div>
            <figcaption>
              <span>{t('site:diagrams.crane', 'Traditional crane')}</span>
              <span>{t('site:diagrams.craneStep', 'Step 28 of 28')}</span>
            </figcaption>
          </figure>
        </header>

        <DiagramSamples />

        <section aria-labelledby="workflow-title" className={styles.section}>
          <h2 id="workflow-title">{t('site:diagrams.workflow', 'How to diagram a fold')}</h2>
          <div className={styles.workflow}>
            <div className={styles.workflowCopy}>
              <h3>{t('site:diagrams.sequence', 'Start with the folding sequence')}</h3>
              <p>
                {t(
                  'site:diagrams.sequenceBody',
                  'Fold a sheet step by step in the Fold workspace and bring the sequence into Diagram. The creases, arrows and instructions come with it.'
                )}
              </p>
              <h3>{t('site:diagrams.pose', 'Choose the view for each step')}</h3>
              <p>
                {t(
                  'site:diagrams.poseBody',
                  'Use a flat view for a valley fold. When a fold lifts off the page, turn the model in 3D to show where the paper goes. Add a close-up, a fold arrow or a caption where a reader needs one.'
                )}
              </p>
              <h3>{t('site:diagrams.print', 'Lay out the printed pages')}</h3>
              <p>
                {t(
                  'site:diagrams.printBody',
                  'Arrange steps in a grid or let them wind across the page. Add a title block and paper size, then export the PDF or save the individual step pictures.'
                )}
              </p>
            </div>
            <div className={styles.workflowFigures}>
              <LandingFigure
                name="diagram-pose"
                alt={t(
                  'landing:diagram.pose.figureAlt',
                  'A box folded in 3D and turned to show its inside, in the Diagram’s Pose view.'
                )}
              />
              <figure className={styles.roseDetail}>
                <img src={SAMPLE_DIR + 'rose-collapse.webp'} width="1128" height="522" alt="" loading="lazy" />
                <figcaption>
                  {t('site:diagrams.roseCaption', 'Two views of the Kawasaki Rose collapse, from the diagram in progress.')}
                </figcaption>
              </figure>
            </div>
          </div>
        </section>
      </article>
    </SiteLayout>
  );
}
