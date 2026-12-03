import { ArrowDown, ArrowRight, ArrowUpRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ANALYTICS_EVENTS, track } from '../../analytics';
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

function DiagramFeatures() {
  const { t } = useTranslation();
  const features = [
    {
      image: 'import',
      heading: t('site:diagrams.importTitle', 'Import folding steps'),
      body: t('site:diagrams.importBody', 'Send a sequence from Fold, or pick individual steps from inside Diagram. The crease lines, arrows and instructions come with them. You can also import a Defox diagram.'),
      alt: t('site:diagrams.importAlt', 'Two steps selected in the Fold import picker. Each card previews the fold and its instruction.'),
    },
    {
      image: 'annotate',
      heading: t('site:diagrams.annotateTitle', 'Annotate a step'),
      body: t('site:diagrams.annotateBody', 'Draw a fold arrow to show which way a flap moves. Add a magnified detail when a crease or a small reverse fold is hard to see.'),
      alt: t('site:diagrams.annotateAlt', 'A magnified crane detail with a dashed crease and a curved arrow showing where to fold the tip.'),
    },
    {
      image: 'simulate',
      heading: t('site:diagrams.simulateTitle', 'Capture a simulated fold'),
      body: t('site:diagrams.simulateBody', 'Move the fold slider until the paper is halfway through a fold. Turn the view and save that moment as a diagram step.'),
      alt: t('site:diagrams.simulateAlt', 'The box partway through a simulated fold, with the fold slider set to 56%.'),
    },
    {
      image: 'rose',
      heading: t('site:diagrams.spatialTitle', 'Show a fold in 3D'),
      body: t('site:diagrams.spatialBody', 'Turn a 3D step to show how the paper sits in space. These two views from a Kawasaki Rose diagram in progress show the twist at the center of the collapse.'),
      alt: t('site:diagrams.spatialAlt', 'Two angled views of the Kawasaki Rose collapse show how the center twists and the sides rise.'),
    },
  ];

  return (
    <section id="features" aria-labelledby="features-title" className={styles.section}>
      <h2 id="features-title">{t('site:diagrams.features', 'Diagram editor features')}</h2>
      <div className={styles.featureGrid}>
        <div className={styles.poseFeature}>
          <div className={styles.featureCopy}>
            <h3>{t('site:diagrams.spreadTitle', 'Pose the folded figure')}</h3>
            <p>{t('site:diagrams.spreadBody', 'In Pose, choose which side of the folded paper to show. Spread the layers apart to reveal a hidden flap, then adjust the spacing and direction until the next fold is clear.')}</p>
          </div>
          <div className={styles.comparison}>
            <figure>
              <img src={SAMPLE_DIR + 'features/folded.webp'} width="480" height="320" alt="" loading="lazy" />
              <figcaption>{t('site:diagrams.foldedLabel', 'Layers together')}</figcaption>
            </figure>
            <figure>
              <img src={SAMPLE_DIR + 'features/spread.webp'} width="480" height="320" alt="" loading="lazy" />
              <figcaption>{t('site:diagrams.spreadLabel', 'Layers spread')}</figcaption>
            </figure>
          </div>
        </div>
        {features.map(({ image, heading, body, alt }) => (
          <div key={image} className={styles.feature}>
            <img src={SAMPLE_DIR + 'features/' + image + '.webp'} width="960" height="480" alt={alt} loading="lazy" />
            <div className={styles.featureCopy}>
              <h3>{heading}</h3>
              <p>{body}</p>
            </div>
          </div>
        ))}
      </div>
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

        <DiagramFeatures />
      </article>
    </SiteLayout>
  );
}
