import {
  ArrowUpRight,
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
import { ANALYTICS_EVENTS, track } from '../../analytics';
import { DiagramFeatures } from './DiagramFeatures';
import { DiagramTutorialVideo } from './DiagramTutorialVideo';
import { LandingFigure } from '../../components/landing/LandingFigure';
import { DIAGRAM_PATH } from '../../routing/paths';
import styles from './DiagramsPage.module.css';
import {
  PRODUCT_MARK_ICON as MARK,
  ProductClosing,
  ProductHero,
  ProductMark,
  ProductPage,
  ProductPlate,
  ProductPoints,
  ProductSection,
  ProductSplit,
} from './ProductPage';

const SAMPLE_DIR = '/diagram-samples/';

function DiagramSamples() {
  const { t } = useTranslation();
  const samples = [
    {
      id: 'boat',
      steps: 12,
      pages: 2,
      title: t('site:diagrams.boat', 'Paper boat'),
      detail: t('site:diagrams.boatDetail', 'Traditional origami boat'),
    },
    {
      id: 'box',
      steps: 10,
      pages: 2,
      title: t('site:diagrams.box', 'Origami box'),
      detail: t(
        'site:diagrams.boxDetail',
        'Origami box design, showcasing Ori Studio’s ability to solve the layer ordering of 3D models'
      ),
    },
    {
      id: 'crane',
      steps: 28,
      pages: 4,
      title: t('site:diagrams.crane', 'Traditional crane'),
      detail: t('site:diagrams.craneDetail', 'The traditional origami crane'),
    },
  ] as const;

  return (
    <ProductSection id="examples" title={t('site:diagrams.examples', 'Printable diagram examples')}>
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
    </ProductSection>
  );
}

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
      title: t('site:diagrams.details.layout.title', 'Pages lay themselves out'),
      body: t(
        'site:diagrams.details.layout.body',
        'Steps follow a ribbon down the page, or sit in a grid. Drag any of them to adjust.'
      ),
    },
    {
      id: 'paper',
      icon: <StickyNote {...MARK} />,
      title: t('site:diagrams.details.paper.title', 'Paper and a title block'),
      body: t(
        'site:diagrams.details.paper.body',
        'A4, A5, B5 or US Letter, with the title, credits and crease pattern on page one.'
      ),
    },
    {
      id: 'turns',
      icon: <FlipHorizontal2 {...MARK} />,
      title: t('site:diagrams.details.turns.title', 'Turn over and rotate'),
      body: t(
        'site:diagrams.details.turns.body',
        'Turns sit between steps, and their symbol prints in the gap.'
      ),
    },
    {
      id: 'script',
      icon: <Languages {...MARK} />,
      title: t('site:diagrams.details.script.title', 'Captions in your script'),
      body: t(
        'site:diagrams.details.script.body',
        'Latin, Cyrillic, Greek and Arabic are built in. Chinese, Japanese and Korean fonts load when needed.'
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
    <ProductSection
      id="details"
      title={t('site:diagrams.details.title', 'From the first arrow to the final diagram')}
      lead={t(
        'site:diagrams.details.lead',
        'The steps arrange themselves on the page. Adjust what you want, then print or export.'
      )}
    >
      {/* The Pages view, and beside it the four things it sets. */}
      <ProductSplit
        figure={
          <LandingFigure
            name="diagram-pages"
            alt={t(
              'site:diagrams.details.pagesAlt',
              'The Pages view: the crane diagram’s first page, with its title block and steps along a ribbon, beside the page settings.'
            )}
          />
        }
      >
        <ProductPoints points={pagePoints} />
      </ProductSplit>
      <ul
        className={styles.formats}
        aria-label={t('site:diagrams.details.formatsLabel', 'Export formats')}
      >
        {formats.map(({ icon, name, detail }) => (
          <li key={name}>
            <ProductMark>{icon}</ProductMark>
            <h3>{name}</h3>
            <p>{detail}</p>
          </li>
        ))}
      </ul>
    </ProductSection>
  );
}

export function DiagramsPage() {
  const { t } = useTranslation();
  return (
    <ProductPage>
      <ProductHero
        eyebrow={t('site:diagrams.eyebrow', 'Free origami diagram software')}
        title={t('site:diagrams.title', 'Create origami diagrams')}
        lead={t(
          'site:diagrams.lead',
          'Ori Studio allows you to draw professional diagrams without ever having to touch a vector graphics editor.'
        )}
        workspace={DIAGRAM_PATH}
      >
        <ProductPlate
          caption={[
            t('site:diagrams.crane', 'Traditional crane'),
            t('site:diagrams.craneStep', 'Step 28 of 28'),
          ]}
        >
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
        </ProductPlate>
      </ProductHero>

      <DiagramSamples />

      <ProductSection
        id="features"
        title={t('site:diagrams.features', 'Diagram editor features')}
        lead={t('site:diagrams.featuresLead', 'Every picture below is a capture from the editor.')}
      >
        <DiagramFeatures />
      </ProductSection>

      <DiagramDetails />

      <ProductSection
        id="tutorial"
        title={t('site:diagrams.tutorial.title', 'Watch a diagram come together')}
        lead={t(
          'site:diagrams.tutorial.lead',
          'The getting-started tutorial, start to finish. It shows an earlier version of the editor.'
        )}
      >
        <DiagramTutorialVideo />
      </ProductSection>

      <ProductClosing
        title={t('site:diagrams.start.title', 'Start your first diagram')}
        body={t(
          'site:diagrams.start.body',
          'The editor opens in your browser with nothing to install. An empty diagram offers a finished crane to open, if you would rather start from an example.'
        )}
        workspace={DIAGRAM_PATH}
      />
    </ProductPage>
  );
}
