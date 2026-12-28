import {
  Ban,
  BetweenVerticalStart,
  Crosshair,
  Eye,
  FileDown,
  Layers,
  ListOrdered,
  ListRestart,
  PenTool,
  Rotate3d,
  Send,
  SquareStack,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LANDING_FIGURE_SIZES, LandingFigure } from '../../components/landing/LandingFigure';
import { LandingSwipeCarousel } from '../../components/landing/LandingSwipeCarousel';
import { useIsPhoneSurface } from '../../platform/mobileSurface';
import { FOLD_PATH } from '../../routing/paths';
import styles from './FoldPage.module.css';
import {
  FOLD_PAIR_SIZE,
  type FoldPairId,
  foldPairSrc,
  NAMED_FOLD_IDS,
  type NamedFoldId,
  SEQUENCE_PICTURE_IDS,
} from './foldPageFigures';
import { FoldPublishedModel } from './FoldPublishedModel';
import { FoldSequencePlayer } from './FoldSequencePlayer';
import {
  PRODUCT_MARK_ICON as MARK,
  ProductClosing,
  ProductHero,
  ProductPage,
  ProductPaper,
  ProductPlate,
  ProductPoints,
  ProductSection,
  ProductShowcase,
} from './ProductPage';

interface FoldCard {
  id: FoldPairId;
  name: string;
  detail: string;
  alt: string;
  /** Whose model the picture is of, when it is someone's. */
  credit?: string;
}

/** A card's picture: two papers with an arrow between them, the app's own drawing. */
function FoldPair({ id, alt, on }: { id: FoldPairId; alt: string; on: 'plate' | 'slide' }) {
  return (
    <img
      className={styles.pair}
      data-on={on}
      src={foldPairSrc(id)}
      alt={alt}
      width={FOLD_PAIR_SIZE.width}
      height={FOLD_PAIR_SIZE.height}
      loading="lazy"
      decoding="async"
    />
  );
}

/**
 * A row of pictures, each two papers with an arrow between them, over the name of what it
 * shows and what that does. The pictures are the app's own
 * (`scripts/capture-fold-page-figures.mjs`).
 */
function FoldCards({ cards, across }: { cards: readonly FoldCard[]; across: 3 | 4 }) {
  return (
    <ul className={styles.cards} data-across={across}>
      {cards.map(({ id, name, detail, alt, credit }) => (
        <li key={id}>
          <ProductPlate quiet>
            <FoldPair id={id} alt={alt} on="plate" />
          </ProductPlate>
          <h3>{name}</h3>
          <p>{detail}</p>
          {credit && <p className={styles.credit}>{credit}</p>}
        </li>
      ))}
    </ul>
  );
}

/**
 * The named folds one at a time, swiped: the landing's own slideshow, each fold's picture on
 * the page's paper in the frame a screenshot would fill. For a phone, where the cards
 * stand in one column and eight of them are most of the page's length.
 */
function FoldSlides({
  label,
  cards,
}: {
  label: string;
  cards: readonly (FoldCard & { id: NamedFoldId })[];
}) {
  return (
    <LandingSwipeCarousel
      showTabs={false}
      label={label}
      items={cards.map(({ id, name, detail, alt }) => ({
        id: `fold-tool-${id}` as const,
        title: name,
        body: detail,
        media: (
          <ProductPaper>
            <FoldPair id={id} alt={alt} on="slide" />
          </ProductPaper>
        ),
      }))}
    />
  );
}

/**
 * The folds with tools of their own, each pictured as the Diagram workspace draws its
 * step, beside the paper it leaves. The words under each are the ones its tool says in the
 * workspace, so the page and the app describe a fold the same way. Collapse comes last:
 * the tool for a fold that none of the others makes.
 */
function NamedFolds() {
  const { t } = useTranslation();
  const phone = useIsPhoneSurface();
  const folds: Record<NamedFoldId, { name: string; detail: string }> = {
    'inside-reverse': {
      name: t('site:fold.named.insideReverse.name', 'Inside reverse fold'),
      detail: t(
        'site:fold.named.insideReverse.detail',
        'Reverse a flap inside itself, reversing its spine.'
      ),
    },
    'outside-reverse': {
      name: t('site:fold.named.outsideReverse.name', 'Outside reverse fold'),
      detail: t(
        'site:fold.named.outsideReverse.detail',
        'Wrap a flap around the outside, reversing its spine.'
      ),
    },
    squash: {
      name: t('site:fold.named.squash.name', 'Squash fold'),
      detail: t(
        'site:fold.named.squash.detail',
        'Open a two-layer flap and press it flat, its spine onto its hinge.'
      ),
    },
    petal: {
      name: t('site:fold.named.petal.name', 'Petal fold'),
      detail: t(
        'site:fold.named.petal.detail',
        'Lift a flap’s lower point along a hinge while its sides fold in along two kite creases.'
      ),
    },
    'rabbit-ear': {
      name: t('site:fold.named.rabbitEar.name', 'Rabbit ear'),
      detail: t(
        'site:fold.named.rabbitEar.detail',
        'Fold a triangle’s corners in along their bisectors, so a point stands up.'
      ),
    },
    crimp: {
      name: t('site:fold.named.crimp.name', 'Crimp'),
      detail: t(
        'site:fold.named.crimp.detail',
        'Fold a flap in along one line and back out along a second, so its end turns.'
      ),
    },
    swivel: {
      name: t('site:fold.named.swivel.name', 'Swivel fold'),
      detail: t(
        'site:fold.named.swivel.detail',
        'Swivel an edge onto a line, pivoting at a point.'
      ),
    },
    collapse: {
      name: t('site:fold.named.collapse.name', 'Collapse'),
      detail: t(
        'site:fold.named.collapse.detail',
        'When no tool fits, draw the creases one by one, set each to mountain or valley, and the paper folds along all of them in a single step.'
      ),
    },
  };

  const cards = NAMED_FOLD_IDS.map((id) => ({
    id,
    ...folds[id],
    alt: t(
      'site:fold.named.alt',
      '{{fold}}: the step as a diagram draws it, then the paper it leaves.',
      { fold: folds[id].name }
    ),
  }));

  return (
    <>
      {phone ? (
        <FoldSlides label={t('site:fold.named.label', 'Fold tools')} cards={cards} />
      ) : (
        <FoldCards across={4} cards={cards} />
      )}
      <p className={styles.aside}>
        {t(
          'site:fold.named.more',
          'Pleats, tucks, open sinks, closed sinks and unsinks have tools of their own too.'
        )}
      </p>
    </>
  );
}

/** What is done to a sequence rather than to the paper: a picture each, then the rest. */
function SequenceWork() {
  const { t } = useTranslation();
  const cards: Record<(typeof SEQUENCE_PICTURE_IDS)[number], Omit<FoldCard, 'id'>> = {
    repeat: {
      name: t('site:fold.sequence.repeat.name', 'Repeat'),
      detail: t(
        'site:fold.sequence.repeat.detail',
        'Fold a range of steps again across a symmetry axis, on the other side or behind.'
      ),
      alt: t(
        'site:fold.sequence.repeat.alt',
        'A square with one lower corner folded in, then the same fold repeated on the other lower corner.'
      ),
    },
    unfold: {
      name: t('site:fold.sequence.unfold.name', 'Unfold to step'),
      detail: t(
        'site:fold.sequence.unfold.detail',
        'Return the paper to an earlier step’s pose, keeping every crease made since.'
      ),
      alt: t(
        'site:fold.sequence.unfold.alt',
        'A bird base, then the same paper unfolded to its starting square with every crease of the base on it.'
      ),
    },
    import: {
      name: t('site:fold.sequence.import.name', 'Import crease pattern'),
      detail: t(
        'site:fold.sequence.import.detail',
        'The paper folds along a whole imported crease pattern in one step, for a state that can’t be reached one fold at a time.'
      ),
      alt: t(
        'site:fold.sequence.import.alt',
        'A crease pattern of parallel folds on a square, the mountain folds red and the valley folds blue, then the paper folded along them into a narrow strip of pleats.'
      ),
      credit: t(
        'site:fold.sequence.import.credit',
        'Pictured: Self-folding Fan, designed by {{designer}}.',
        { designer: 'Malcolm Smith' }
      ),
    },
  };

  return (
    <>
      <FoldCards across={3} cards={SEQUENCE_PICTURE_IDS.map((id) => ({ id, ...cards[id] }))} />
      <div className={styles.more}>
        <ProductPoints
          across
          points={[
            {
              id: 'insert',
              icon: <BetweenVerticalStart {...MARK} />,
              title: t('site:fold.sequence.insert.title', 'Insert a step'),
              body: t(
                'site:fold.sequence.insert.body',
                'Go back to any step and fold there. The new step goes in after it, and every later step is folded again on top of it.'
              ),
            },
            {
              id: 'changed',
              icon: <ListRestart {...MARK} />,
              title: t('site:fold.sequence.changed.title', 'See what a change did'),
              body: t(
                'site:fold.sequence.changed.body',
                'When later steps are folded again, the strip marks each one that lands differently as Changed, and each one that can no longer fold as Broken.'
              ),
            },
            {
              id: 'orders',
              icon: <ListOrdered {...MARK} />,
              title: t('site:fold.sequence.orders.title', 'Choose the layer order'),
              body: t(
                'site:fold.sequence.orders.body',
                'When a fold can land in more than one layer order, preview the arrangements and choose the one you want.'
              ),
            },
          ]}
        />
      </div>
    </>
  );
}

/** A whole-window capture of the workspace, the width of the page. */
function Workspace({ name, alt }: { name: string; alt: string }): ReactNode {
  return <LandingFigure name={name} sizes={LANDING_FIGURE_SIZES.wide} alt={alt} />;
}

export function FoldPage() {
  const { t } = useTranslation();

  return (
    <ProductPage>
      <ProductHero
        eyebrow={t('site:fold.eyebrow', 'Free origami folding software')}
        title={t('site:fold.title', 'Fold paper on screen, one step at a time')}
        lead={t(
          'site:fold.lead',
          'Start from a flat sheet and fold it as you would by hand. Every step keeps its folded shape and its crease pattern, so a finished model is a sequence you can step back through, change and turn into a diagram.'
        )}
        workspace={FOLD_PATH}
      >
        <FoldSequencePlayer />
      </ProductHero>

      <ProductSection
        id="how"
        title={t('site:fold.how.title', 'How a fold is made')}
        lead={t(
          'site:fold.how.lead',
          'Locate the fold line on the paper, choose the layers that move and check the preview. Enter adds the fold to the sequence as a step.'
        )}
      >
        <ProductShowcase
          figure={
            <Workspace
              name="fold-page-tool"
              alt={t(
                'site:fold.how.alt',
                'The Fold workspace part way through a valley fold: the fold line and its arrow on the folded paper, the new crease on the crease pattern, and the tool’s drawing of the layers at the fold line.'
              )}
            />
          }
          points={[
            {
              id: 'locate',
              icon: <Crosshair {...MARK} />,
              title: t('site:fold.how.locate.title', 'Locate the line exactly'),
              body: t(
                'site:fold.how.locate.body',
                'Each of the seven origami axioms is a way to place the line, as is a crease already there or a free line. Points snap to corners, marks, crease crossings, midpoints and edges.'
              ),
            },
            {
              id: 'layers',
              icon: <Layers {...MARK} />,
              title: t('site:fold.how.layers.title', 'Pick which layers move'),
              body: t(
                'site:fold.how.layers.body',
                'The tool draws the layers at the fold line, top to bottom. Click a layer to include or exclude its flap, and fold one flap, several, or all of them.'
              ),
            },
            {
              id: 'preview',
              icon: <Eye {...MARK} />,
              title: t('site:fold.how.preview.title', 'See it before it lands'),
              body: t(
                'site:fold.how.preview.body',
                'The folded paper, the crease pattern and the step’s written instruction all show the fold before you press Enter.'
              ),
            },
          ]}
        />
      </ProductSection>

      <ProductSection
        id="folds"
        title={t('site:fold.named.title', 'Every fold is a tool')}
        lead={t(
          'site:fold.named.lead',
          'Pick one from the tool rail and it lands as a single step, however many layers it moves. Each is pictured as the Diagram workspace draws its step, beside the paper it leaves.'
        )}
      >
        <NamedFolds />
      </ProductSection>

      <ProductSection
        id="paper"
        title={t('site:fold.paper.title', 'It folds like paper')}
        lead={t(
          'site:fold.paper.lead',
          'The workspace knows which layer lies on which at every step, so a fold moves the paper a real fold would move, and stops where real paper would.'
        )}
      >
        <ProductShowcase
          figure={
            <Workspace
              name="fold-page-angle"
              alt={t(
                'site:fold.paper.alt',
                'The same valley fold stopped at 105 degrees: the flap stands up from the model in a 3D view, and the tool shows the fold angle.'
              )}
            />
          }
          points={[
            {
              id: 'angle',
              icon: <Rotate3d {...MARK} />,
              title: t('site:fold.paper.angle.title', 'Folds can stop part way'),
              body: t(
                'site:fold.paper.angle.body',
                'Set the fold angle below 180° and the flap stands up. The view turns to 3D, and the standing paper can be folded again.'
              ),
            },
            {
              id: 'refused',
              icon: <Ban {...MARK} />,
              title: t('site:fold.paper.refused.title', 'Paper cannot pass through paper'),
              body: t(
                'site:fold.paper.refused.body',
                'A fold that would push paper through other paper is refused, and the message says what to do: fold less far, or fold that paper out of the way first.'
              ),
            },
            {
              id: 'order',
              icon: <SquareStack {...MARK} />,
              title: t('site:fold.paper.order.title', 'Layers stay in order'),
              body: t(
                'site:fold.paper.order.body',
                'Spread layers draws a flat stack with its layers apart, as a diagram does. Adjust order changes which layers lie in front, with no new crease.'
              ),
            },
          ]}
        />
      </ProductSection>

      <ProductSection
        id="sequence"
        title={t('site:fold.sequence.title', 'Work on the whole sequence')}
        lead={t(
          'site:fold.sequence.lead',
          'Every step stays in the strip above the paper. Go back to any of them, repeat them, or insert a new step between two.'
        )}
      >
        <SequenceWork />
      </ProductSection>

      <ProductSection
        id="diagram"
        title={t('site:fold.out.title', 'From a sequence to a diagram')}
        lead={t(
          'site:fold.out.lead',
          'The steps you folded are the steps of the diagram. Send them to the Diagram workspace, or save them as files.'
        )}
      >
        <FoldPublishedModel />
        <div className={styles.more}>
          <ProductPoints
            across
            points={[
              {
                id: 'diagram',
                icon: <Send {...MARK} />,
                title: t('site:fold.out.diagram.title', 'Send the steps to Diagram'),
                body: t(
                  'site:fold.out.diagram.body',
                  'Each step arrives drawn, with its fold lines, arrows and instruction, ready to lay out on pages and print.'
                ),
              },
              {
                id: 'files',
                icon: <FileDown {...MARK} />,
                title: t('site:fold.out.files.title', 'Export the sequence'),
                body: t(
                  'site:fold.out.files.body',
                  'Export FOLD saves the whole sequence as one FOLD file, with a frame for each step. Export steps saves the crease pattern step by step, each page marking the creases its step adds.'
                ),
              },
              {
                id: 'edit',
                icon: <PenTool {...MARK} />,
                title: t('site:fold.out.edit.title', 'Send a step to Edit'),
                body: t(
                  'site:fold.out.edit.body',
                  'Send to Edit puts the selected step’s crease pattern on the Edit canvas, with its precreases as auxiliary lines.'
                ),
              },
            ]}
          />
        </div>
      </ProductSection>

      <ProductClosing
        title={t('site:fold.start.title', 'Make your first fold')}
        body={t(
          'site:fold.start.body',
          'The workspace opens in your browser on a square ready to fold, with nothing to install.'
        )}
        workspace={FOLD_PATH}
      />
    </ProductPage>
  );
}
