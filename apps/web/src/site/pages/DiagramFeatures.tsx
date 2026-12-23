import { useTranslation } from 'react-i18next';
import { LandingSwipeCarousel } from '../../components/landing/LandingSwipeCarousel';
import { DesignedBy } from '../../components/start/DesignedBy';
import { START_FIGURES } from '../../components/start/startFigures';
import { useIsPhoneSurface } from '../../platform/mobileSurface';
import { DiagramFeature } from './DiagramFeature';
import { useDiagramFoldScrubber } from './DiagramFoldScrubber';
import { DiagramPoseAnimation } from './DiagramPoseAnimation';
import styles from './DiagramFeatures.module.css';

const ART = '/diagram-samples/features/';

/**
 * A drawing made for one background, filling a slide's frame. `mat` is the colour of the
 * drawing's own margin: the frame is rarely its shape, and whatever shows beside it has to
 * be more of the same paper.
 */
function drawing(file: string, alt: string, mat: string) {
  return (
    <img
      className={styles.drawing}
      src={ART + file + '.webp'}
      alt={alt}
      loading="lazy"
      decoding="async"
      style={{ background: mat }}
    />
  );
}

/**
 * The editor's features, in the order the page reads them.
 *
 * Every one with more than a single view is the landing page's own slideshow
 * (`LandingSwipeCarousel`): tabs, a track to swipe, arrows, dots. Two kinds of picture go
 * in it. The Fold and Annotate sections show the whole window, captured in both themes by
 * `scripts/capture-diagrams-page-figures.mjs`. Pose and 3D show a recording or a drawing of
 * the paper alone.
 */
export function DiagramFeatures() {
  const { t } = useTranslation();
  const phone = useIsPhoneSurface();
  const scrubber = useDiagramFoldScrubber();

  return (
    <>
      <DiagramFeature
        id="diagrams-pose"
        layout="stacked"
        title={t('site:diagrams.spreadTitle', 'Pose the folded figure')}
        body={t(
          'site:diagrams.spreadBody',
          'Ori Studio allows for posing the folded figure at any angle, and provides methods for showing the 3D shape of hidden layers using ‘spread’.'
        )}
      >
        <LandingSwipeCarousel
          showTabs={!phone}
          label={t('site:diagrams.pose.label', 'Pose examples')}
          items={[
            {
              id: 'diagrams-pose-penguin',
              title: t('site:diagrams.pose.penguin.title', 'Penguin · 3D'),
              body: t(
                'site:diagrams.pose.penguin.body',
                'Spread can be applied to 3D folded figures, allowing for realistic visualization of complex models.'
              ),
              media: (
                <DiagramPoseAnimation
                  src={ART + 'pose-penguin'}
                  alt={t(
                    'site:diagrams.pose.penguin.alt',
                    'The penguin’s flippers lift away from its body as the view turns toward its side.'
                  )}
                  credit={<DesignedBy designer={START_FIGURES.penguin.designer} />}
                />
              ),
            },
            {
              id: 'diagrams-pose-crane',
              title: t('site:diagrams.pose.crane.title', 'Crane · 2D'),
              body: t(
                'site:diagrams.pose.crane.body',
                'Spread can be applied to flat models too, showing the 3D form of the hidden layers to clearly visualize the current state of the figure.'
              ),
              media: (
                <DiagramPoseAnimation
                  src={ART + 'pose-crane'}
                  alt={t(
                    'site:diagrams.pose.crane.alt',
                    'The pointed layers of a flat pink crane fan apart, first to one side and then to the other.'
                  )}
                />
              ),
            },
            {
              id: 'diagrams-pose-fan',
              title: t('site:diagrams.pose.fan.title', 'Pleated fan · 2D'),
              body: t(
                'site:diagrams.pose.fan.body',
                'You can capture a simulation as a step, allowing you to show complex collapses that are time-consuming to draw by hand.'
              ),
              media: (
                <DiagramPoseAnimation
                  src={ART + 'pose-fan'}
                  alt={t(
                    'site:diagrams.pose.fan.alt',
                    'A flat stack of pleats opens, then turns edge-on to show the zigzag folds of the fan.'
                  )}
                  credit={t('site:diagrams.pose.designedBy', 'Designed by {{designer}}', {
                    designer: 'Malcolm Smith',
                  })}
                />
              ),
            },
          ]}
        />
      </DiagramFeature>

      <DiagramFeature
        id="diagrams-fold"
        layout="stacked"
        title={t('site:diagrams.fold.title', 'Fold the model on screen first')}
        body={t(
          'site:diagrams.fold.body',
          'Work the sequence out in the Fold workspace, digitally folding a model as you would with your hands. Every step keeps its folded shape and its crease pattern, and each one can be imported into the Diagram workspace with its annotations already drawn.'
        )}
      >
        <LandingSwipeCarousel
          showTabs={!phone}
          label={t('site:diagrams.fold.label', 'From Fold to Diagram')}
          items={[
            {
              id: 'diagrams-fold-sequence',
              title: t('site:diagrams.fold.sequence.title', 'Fold the model'),
              body: t(
                'site:diagrams.fold.sequence.body',
                'The Fold workspace allows you to perform folding actions sequentially on paper — precreasing, mountain, valley, swivel, etc. all work like they would on a physical sheet of paper. This allows you to build up your model one step at a time and saves huge amounts of time spent drawing manual crease patterns for each step.'
              ),
              figure: 'diagrams-fold-sequence',
              figureAlt: t(
                'site:diagrams.fold.sequence.alt',
                'The Fold workspace: a strip of ten folding steps above a yellow petal-folded flap and its crease pattern, with the fold tools at the left.'
              ),
            },
            {
              id: 'diagrams-fold-import',
              title: t('site:diagrams.fold.import.title', 'Import the steps'),
              body: t(
                'site:diagrams.fold.import.body',
                'In Diagram, choose the folds to bring across. Each arrives drawn, with its fold lines, arrows and instruction. Diagram also imports crease-pattern files and Defox projects.'
              ),
              figure: 'diagrams-fold-import',
              figureAlt: t(
                'site:diagrams.fold.import.alt',
                'Diagram’s Add from Fold window: a card for each fold of the bird base with its arrows and instruction, the first three selected.'
              ),
            },
          ]}
        />
      </DiagramFeature>

      <DiagramFeature
        id="diagrams-annotate"
        layout="stacked"
        title={t('site:diagrams.annotateTitle', 'Annotate a step')}
        body={t(
          'site:diagrams.annotateBody',
          'Give the reader both a direction and a destination. Snap a valley or mountain arrow to the paper, mark where the crease belongs, and enlarge a small detail. For a flap hidden under another layer, add an X-ray window.'
        )}
      >
        <LandingSwipeCarousel
          showTabs={!phone}
          label={t('site:diagrams.annotate.label', 'Annotation examples')}
          items={[
            {
              id: 'diagrams-annotate-arrows',
              title: t('site:diagrams.annotate.arrows.title', 'Arrows and lines'),
              body: t(
                'site:diagrams.annotate.arrows.body',
                'Ori Studio supports a wide range of annotation symbols for diagramming, with more on the way!'
              ),
              figure: 'diagrams-annotate-arrows',
              figureAlt: t(
                'site:diagrams.annotate.arrows.alt',
                'Annotate on a crane step: push arrows at both sides, curved fold arrows, and mountain and valley lines on the paper, with the tool rail at the left.'
              ),
            },
            {
              id: 'diagrams-annotate-marks',
              title: t('site:diagrams.annotate.marks.title', 'Reference marks'),
              body: t(
                'site:diagrams.annotate.marks.body',
                'The crane’s first step. Fold-and-unfold arrows make the two creases, and circles mark the corners that come together.'
              ),
              figure: 'diagrams-annotate-marks',
              figureAlt: t(
                'site:diagrams.annotate.marks.alt',
                'Annotate on the first step: a square with two fold-and-unfold arrows, dashed fold lines and circles on three corners.'
              ),
            },
            {
              id: 'diagrams-annotate-hidden',
              title: t('site:diagrams.annotate.hidden.title', 'Hidden lines'),
              body: t(
                'site:diagrams.annotate.hidden.body',
                'A dotted outline shows where the flap will land, so the reader sees the result before making the fold.'
              ),
              figure: 'diagrams-annotate-hidden',
              figureAlt: t(
                'site:diagrams.annotate.hidden.alt',
                'Annotate on a step where a flap folds upward: a dotted outline above the paper marks where the flap ends up.'
              ),
            },
            {
              id: 'diagrams-annotate-callouts',
              title: t('site:diagrams.annotate.callouts.title', 'Callouts'),
              body: t(
                'site:diagrams.annotate.callouts.body',
                'A callout points at one flap and names the steps to repeat behind it.'
              ),
              figure: 'diagrams-annotate-callouts',
              figureAlt: t(
                'site:diagrams.annotate.callouts.alt',
                'Annotate on a step with a boxed callout reading 5-8, joined to a flap by a leader line.'
              ),
            },
            {
              id: 'diagrams-annotate-enlarge',
              title: t('site:diagrams.annotate.enlarge.title', 'Mark an area'),
              body: t(
                'site:diagrams.annotate.enlarge.body',
                'Circle a small part of the model. The steps that follow show that area larger.'
              ),
              figure: 'diagrams-annotate-enlarge',
              figureAlt: t(
                'site:diagrams.annotate.enlarge.alt',
                'Annotate on a step with a large circle drawn around the crane’s head.'
              ),
            },
            {
              id: 'diagrams-annotate-enlarged',
              title: t('site:diagrams.annotate.enlarged.title', 'Enlarged steps'),
              body: t(
                'site:diagrams.annotate.enlarged.body',
                'The crane’s head, enlarged from the area marked on the step before. The fold line and its arrow have room to be read at print size.'
              ),
              figure: 'diagrams-annotate-enlarged',
              figureAlt: t(
                'site:diagrams.annotate.enlarged.alt',
                'Annotate on an enlarged step: the tip of the crane’s head with a dashed fold line and a curved fold-and-unfold arrow.'
              ),
            },
          ]}
        />
      </DiagramFeature>

      <DiagramFeature
        id="diagrams-simulate"
        reverse
        title={t('site:diagrams.simulateTitle', 'Capture a simulated fold')}
        body={t(
          'site:diagrams.simulateBody',
          'Ori Studio allows for simulating the collapse of a model and snapshotting the paper at any point in the simulation. This is incredibly useful for visualizing complex collapses.'
        )}
        control={scrubber.control}
      >
        {scrubber.picture}
      </DiagramFeature>

      <DiagramFeature
        id="diagrams-3d"
        title={t('site:diagrams.spatialTitle', 'Show a fold in 3D')}
        body={t(
          'site:diagrams.spatialBody',
          'A 3D step renders crisply at any angle, with perspective, ensuring that your diagram is as physically accurate as possible.'
        )}
      >
        <LandingSwipeCarousel
          showTabs={!phone}
          label={t('site:diagrams.spatial.label', '3D examples')}
          items={[
            {
              id: 'diagrams-3d-rose',
              title: t('site:diagrams.spatial.rose.title', 'Kawasaki Rose'),
              body: t(
                'site:diagrams.spatial.rose.body',
                'Two steps from the Kawasaki Rose diagram in progress show how the center twists as the paper collapses.'
              ),
              media: drawing(
                'rose',
                t(
                  'site:diagrams.spatialAlt',
                  'Two angled views of the Kawasaki Rose collapse show how the center twists and the sides rise.'
                ),
                '#f7f1ea'
              ),
            },
            {
              id: 'diagrams-3d-box',
              title: t('site:diagrams.spatial.box.title', 'Origami box'),
              body: t(
                'site:diagrams.spatial.box.body',
                'An angled view shows how the flap wraps over the wall and tucks inside the box.'
              ),
              media: drawing(
                'box-walls',
                t(
                  'site:diagrams.spatial.box.alt',
                  'An angled view of the box as a flap folds over the wall, beside the finished open box.'
                ),
                '#ecf4ef'
              ),
            },
          ]}
        />
      </DiagramFeature>
    </>
  );
}
