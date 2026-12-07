import {
  ArrowRight,
  ArrowUpRight,
  Download,
  FileText,
  FlipHorizontal2,
  Images,
  Languages,
  Printer,
  Route,
  Shapes,
  StickyNote,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ANALYTICS_EVENTS, track } from '../../analytics';
import { DiagramFeatures } from './DiagramFeatures';
import { DiagramTutorialVideo } from './DiagramTutorialVideo';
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
      id: 'boat',
      steps: 12,
      pages: 2,
      title: t('site:diagrams.boat', 'Paper boat'),
      detail: t('site:diagrams.boatDetail', 'A rectangle opens into a boat with one last pull.'),
    },
    {
      id: 'box',
      steps: 10,
      pages: 2,
      title: t('site:diagrams.box', 'Origami box'),
      detail: t(
        'site:diagrams.boxDetail',
        'Flat folds establish the base. Angled views show how the walls stand up.'
      ),
    },
    {
      id: 'crane',
      steps: 28,
      pages: 4,
      title: t('site:diagrams.crane', 'Traditional crane'),
      detail: t(
        'site:diagrams.craneDetail',
        'Follow the reverse folds that shape the neck, tail and beak.'
      ),
    },
  ] as const;

  return (
    <section id="examples" aria-labelledby="examples-title" className={styles.section}>
      <div className={styles.sectionHead}>
        <h2 id="examples-title">{t('site:diagrams.examples', 'Printable diagram examples')}</h2>
        <p>
          {t(
            'site:diagrams.examplesLead',
            'Three diagrams laid out and exported in Ori Studio. Open one to see the result at print size.'
          )}
        </p>
      </div>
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
                <img
                  src={SAMPLE_DIR + id + '-preview.webp'}
                  alt=""
                  width="640"
                  height="906"
                  loading="lazy"
                />
              </div>
              <div className={styles.sampleHeading}>
                <h3>{title}</h3>
                <ArrowUpRight size={19} aria-hidden="true" />
              </div>
              <span className={styles.metadata}>
                {t('site:diagrams.fileDetails', '{{steps}} steps · {{pages}} pages · PDF', {
                  steps,
                  pages,
                })}
              </span>
              <p>{detail}</p>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Lucide's default stroke is heavier than the type these sit beside. */
const MARK = { size: 18, strokeWidth: 1.75, 'aria-hidden': true } as const;

/**
 * What happens to the steps once they are drawn: the page they go on, and the files that
 * come out. Each line is a thing the workspace does today.
 *
 * Shown rather than listed. The Pages view is on screen beside the four things it sets, and
 * the formats are four tiles a reader can find theirs among; the eight paragraphs this
 * replaces said the same and were read by nobody.
 */
function DiagramDetails() {
  const { t } = useTranslation();
  const pagePoints = [
    {
      id: 'layout',
      icon: <Route {...MARK} />,
      term: t('site:diagrams.details.layout.title', 'Pages lay themselves out'),
      detail: t(
        'site:diagrams.details.layout.body',
        'Steps follow a ribbon down the page, or sit in a grid. Drag any of them to adjust.'
      ),
    },
    {
      id: 'paper',
      icon: <StickyNote {...MARK} />,
      term: t('site:diagrams.details.paper.title', 'Paper and a title block'),
      detail: t(
        'site:diagrams.details.paper.body',
        'A4, A5, B5 or US Letter, with the title, credits and crease pattern on page one.'
      ),
    },
    {
      id: 'turns',
      icon: <FlipHorizontal2 {...MARK} />,
      term: t('site:diagrams.details.turns.title', 'Turn over and rotate'),
      detail: t(
        'site:diagrams.details.turns.body',
        'Turns sit between steps, and their symbol prints in the gap.'
      ),
    },
    {
      id: 'script',
      icon: <Languages {...MARK} />,
      term: t('site:diagrams.details.script.title', 'Captions in your script'),
      detail: t(
        'site:diagrams.details.script.body',
        'Latin, Cyrillic and Greek are built in. Chinese, Japanese and Korean fonts load when needed.'
      ),
    },
  ];
  // The first three are the files' own names, which no language translates.
  const formats = [
    {
      icon: <FileText {...MARK} />,
      name: 'PDF',
      detail: t(
        'site:diagrams.details.pdf',
        'For printing at home, or with 3 mm of bleed and crop marks for a print shop.'
      ),
    },
    {
      icon: <Shapes {...MARK} />,
      name: 'SVG',
      detail: t('site:diagrams.details.svg', 'Every page on one sheet, with the text still text.'),
    },
    {
      icon: <Images {...MARK} />,
      name: 'PNG',
      detail: t('site:diagrams.details.png', 'Each step as its own picture, at 300 or 600 dpi.'),
    },
    {
      icon: <Printer {...MARK} />,
      name: t('site:diagrams.details.print.title', 'Print'),
      detail: t(
        'site:diagrams.details.print.body',
        'Straight from the editor, on the same pages as the PDF.'
      ),
    },
  ];

  return (
    <section id="details" aria-labelledby="details-title" className={styles.section}>
      <div className={styles.sectionHead}>
        <h2 id="details-title">
          {t('site:diagrams.details.title', 'From the first arrow to the print file')}
        </h2>
        <p>
          {t(
            'site:diagrams.details.lead',
            'The steps arrange themselves on the page. Adjust what you want, then print or export.'
          )}
        </p>
      </div>
      <div className={styles.pages}>
        <LandingFigure
          name="diagram-pages"
          alt={t(
            'site:diagrams.details.pagesAlt',
            'The Pages view: the crane diagram’s first page, with its title block and steps along a ribbon, beside the page settings.'
          )}
        />
        <ul className={styles.points}>
          {pagePoints.map(({ id, icon, term, detail }) => (
            <li key={id}>
              <span className={styles.mark}>{icon}</span>
              <div>
                <h3>{term}</h3>
                <p>{detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <ul
        className={styles.formats}
        aria-label={t('site:diagrams.details.formatsLabel', 'Export formats')}
      >
        {formats.map(({ icon, name, detail }) => (
          <li key={name}>
            <span className={styles.mark}>{icon}</span>
            <h3>{name}</h3>
            <p>{detail}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The two ways in, by where each one runs: the editor in this browser, or the desktop app.
 * The hero and the page's last section offer the same pair, in the same words.
 */
function WaysIn({ locale }: { locale: string }) {
  const { t } = useTranslation();
  return (
    <div className={styles.actions}>
      <Link className={buttonClassName({ variant: 'primary', size: 'lg' })} to={DIAGRAM_PATH}>
        {t('site:diagrams.openWeb', 'Open on web')} <ArrowRight size={16} aria-hidden="true" />
      </Link>
      <Link
        className={buttonClassName({ variant: 'secondary', size: 'lg' })}
        to={pagePath(DOWNLOAD_PAGE, locale)}
      >
        <Download size={16} aria-hidden="true" /> {t('site:nav.download', 'Download')}
      </Link>
    </div>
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
            {/* The words of the page's `<title>`, so the reader a search sent here sees them first. */}
            <p className={styles.eyebrow}>
              {t('site:diagrams.eyebrow', 'Free origami diagram software')}
            </p>
            <h1>{t('site:diagrams.title', 'Create origami diagrams')}</h1>
            <p className={styles.lead}>
              {t(
                'site:diagrams.lead',
                'Start with a crease pattern or a folding sequence. Ori Studio draws each step from your model. Choose the view, add arrows and captions, then export a printable PDF.'
              )}
            </p>
            <WaysIn locale={locale} />
          </div>
          <figure className={styles.plate}>
            <div className={styles.drawing}>
              <img
                src={SAMPLE_DIR + 'folded-crane.webp'}
                width="920"
                height="848"
                alt={t(
                  'site:diagrams.craneAlt',
                  'The final diagram step shows a pink paper crane with its wings open.'
                )}
              />
            </div>
            <figcaption>
              <span>{t('site:diagrams.crane', 'Traditional crane')}</span>
              <span>{t('site:diagrams.craneStep', 'Step 28 of 28')}</span>
            </figcaption>
          </figure>
        </header>

        <DiagramSamples />

        <section id="tutorial" aria-labelledby="tutorial-title" className={styles.section}>
          <div className={styles.sectionHead}>
            <h2 id="tutorial-title">
              {t('site:diagrams.tutorial.title', 'Watch a diagram come together')}
            </h2>
            <p>
              {t(
                'site:diagrams.tutorial.lead',
                'The getting-started tutorial, start to finish. It shows an earlier version of the editor.'
              )}
            </p>
          </div>
          <DiagramTutorialVideo />
        </section>

        <section id="features" aria-labelledby="features-title" className={styles.section}>
          <div className={styles.sectionHead}>
            <h2 id="features-title">{t('site:diagrams.features', 'Diagram editor features')}</h2>
            <p>
              {t('site:diagrams.featuresLead', 'Every picture below is a capture from the editor.')}
            </p>
          </div>
          <DiagramFeatures />
        </section>

        <DiagramDetails />

        <section className={styles.closing} aria-labelledby="start-title">
          <h2 id="start-title">{t('site:diagrams.start.title', 'Start your first diagram')}</h2>
          <p>
            {t(
              'site:diagrams.start.body',
              'The editor opens in your browser with nothing to install. An empty diagram offers a finished crane to open, if you would rather start from an example.'
            )}
          </p>
          <WaysIn locale={locale} />
        </section>
      </article>
    </SiteLayout>
  );
}
