import { useTranslation } from 'react-i18next';
import { PenguinCredit } from '../../components/start/PenguinCredit';
import { useSitePage } from '../useSitePage';
import { DiagramFeature } from './DiagramFeature';
import { DiagramPoseAnimation } from './DiagramPoseAnimation';
import styles from './DiagramFeatures.module.css';

const ART = '/diagram-samples/features/';

function picture(file: string, alt: string) {
  return <img className={styles.image} src={ART + file + '.webp'} alt={alt} loading="lazy" decoding="async" />;
}

const poseExamples = [
  {
    label: 'Penguin · 3D', credit: <PenguinCredit />,
    picture: <DiagramPoseAnimation src={ART + 'pose-penguin'} alt="The penguin’s flippers lift away from its body as the view turns toward its side." />,
    caption: 'Look under the penguin’s flipper. A little space between the layers reveals its lower edge. Turning the model shows where it joins the body.',
  },
  {
    label: 'Crane · 2D',
    picture: <DiagramPoseAnimation src={ART + 'pose-crane'} alt="The pointed layers of a flat pink crane fan apart, first to one side and then to the other." />,
    caption: 'The crane’s two wings overlap in a flat drawing. Change the direction of the spread to bring either wing into view.',
  },
  {
    label: 'Pleated fan · 2D',
    picture: <DiagramPoseAnimation src={ART + 'pose-fan'} alt="A flat stack of pleats opens, then turns edge-on to show the zigzag folds of the fan." />,
    caption: 'Open a stack of pleats, then turn the flat-folded fan in perspective. From the end, you can count the folds and follow their zigzag.',
  },
];

const roseCaptions = [
  'Start with the rose crease pattern open. Four sets of creases meet around the small center square.',
  'The corners rise off the table as the paper starts to bend around the center.',
  'Four ridges rise around the center. You can still trace each one back to its crease in the open sheet.',
  'The white underside comes into view between the ridges as the corners tuck in.',
  'The four ridges form a pinwheel around the center. The white side of the paper peeks through the openings.',
];

// Twenty-one captures from the same camera, packed in three columns so scrubbing never waits on another image.
const roseViews = Array.from({ length: 21 }, (_, index) => {
  const amount = index * 5;
  return {
    label: amount + '%',
    caption: roseCaptions[Math.round(amount / 25)],
    picture: (
      <div className={styles.roseFrame}>
        <img src={ART + 'rose-simulation.webp'} alt={'Kawasaki Rose, step 16, simulated at ' + amount + '% folded.'}
          width="2664" height="3360" loading="lazy" decoding="async"
          style={{ left: -(index % 3) * 100 + '%', top: -Math.floor(index / 3) * 100 + '%' }} />
      </div>
    ),
  };
});

export function DiagramFeatures() {
  const { t } = useTranslation();
  const { locale } = useSitePage();
  // The new editorial copy is being reviewed in English. Keep the current localized introductions.
  const english = locale === 'en';

  return (
    <>
      <DiagramFeature
        feature="diagrams-spread" control="slideshow"
        title={t('site:diagrams.spreadTitle', 'Pose the folded figure')}
        body={english
          ? 'When two flaps share an outline, which one should the folder lift? Spread the layers of a flat fold to show them separately, or turn a 3D model until the flap is easy to see.'
          : t('site:diagrams.spreadBody', 'In Pose, choose which side of the folded paper to show. Spread the layers apart to reveal a hidden flap, then adjust the spacing and direction until the next fold is clear.')}
        views={poseExamples}
      />
      <DiagramFeature
        feature="diagrams-import" reverse
        title={t('site:diagrams.importTitle', 'Import folding steps')}
        body={english
          ? 'A folding sequence you have already worked out makes a good first draft. Bring the whole sequence across from Fold, or choose individual steps in Diagram. Their fold lines, arrows and instructions come with them.'
          : t('site:diagrams.importBody', 'Send a sequence from Fold, or pick individual steps from inside Diagram. The crease lines, arrows and instructions come with them. You can also import a Defox diagram.')}
        views={[
          { label: 'Pick steps in Diagram', picture: picture('import', t('site:diagrams.importAlt', 'Two steps selected in the Fold import picker. Each card previews the fold and its instruction.')),
            caption: 'The previews make it easy to pick just the folds you need. Symmetric precreases can share a single step.' },
          { label: 'Send from Fold', picture: picture('fold-sequence', 'The box sequence in the Fold workspace, with the folds in order above the paper.'),
            caption: 'Send the current fold, or the sequence leading up to it. Starting from existing work? Diagram also imports crease-pattern files and Defox projects.' },
        ]}
      />
      <DiagramFeature
        feature="diagrams-annotate"
        title={t('site:diagrams.annotateTitle', 'Annotate a step')}
        body={english
          ? 'Give the reader both a direction and a destination. Snap a valley or mountain arrow to the paper, mark where the crease belongs, and enlarge a small detail. For a flap hidden under another layer, add an X-ray window.'
          : t('site:diagrams.annotateBody', 'Draw a fold arrow to show which way a flap moves. Add a magnified detail when a crease or a small reverse fold is hard to see.')}
        views={[
          { label: 'Fold arrows', picture: picture('fold-arrows', 'Two box steps with fold lines and arrows pointing to the center.'),
            caption: 'The arrowheads meet at the center of the box. The dashed lines tell the folder where each crease belongs.' },
          { label: 'Close-ups', picture: picture('annotate', t('site:diagrams.annotateAlt', 'A magnified crane detail with a dashed crease and a curved arrow showing where to fold the tip.')),
            caption: 'A close-up gives the crane’s tip enough room for the fold line and arrow to be read at print size.' },
        ]}
      />
      <DiagramFeature
        feature="diagrams-simulate" reverse control="fold-percent" initial={14}
        title={t('site:diagrams.simulateTitle', 'Capture a simulated fold')}
        body={english
          ? 'In step 16 of the Kawasaki Rose, all four corners push inward around the center. Scrub through the collapse to see where the paper lifts. In the editor, you can turn the simulation and save the angle and fold amount as a diagram step.'
          : t('site:diagrams.simulateBody', 'Move the fold slider until the paper is halfway through a fold. Turn the view and save that moment as a diagram step.')}
        views={roseViews}
      />
      <DiagramFeature
        feature="diagrams-3d"
        title={t('site:diagrams.spatialTitle', 'Show a fold in 3D')}
        body={english
          ? 'A top view shows where a crease lands. A lower angle shows how high a wall stands or which way a pocket opens. Choose the angle for each step, especially when a flat sheet starts to take shape.'
          : t('site:diagrams.spatialBody', 'Turn a 3D step to show how the paper sits in space. These two views from a Kawasaki Rose diagram in progress show the twist at the center of the collapse.')}
        views={[
          { label: 'Kawasaki Rose', picture: picture('rose', t('site:diagrams.spatialAlt', 'Two angled views of the Kawasaki Rose collapse show how the center twists and the sides rise.')),
            caption: 'Two steps from the Kawasaki Rose diagram in progress show how the center twists as the paper collapses.' },
          { label: 'Origami box', picture: picture('box-walls', 'An angled view of the box as a flap folds over the wall, beside the finished open box.'),
            caption: 'An angled view shows how the flap wraps over the wall and tucks inside the box.' },
        ]}
      />
    </>
  );
}
