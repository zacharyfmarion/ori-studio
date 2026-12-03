import { useTranslation } from 'react-i18next';
import { PenguinCredit } from '../../components/start/PenguinCredit';
import { useSitePage } from '../useSitePage';
import { DiagramFeature } from './DiagramFeature';
import styles from './DiagramFeatures.module.css';

const ART = '/diagram-samples/features/';

function picture(file: string, alt: string) {
  return <img className={styles.image} src={ART + file + '.webp'} alt={alt} loading="lazy" decoding="async" />;
}

function penguins(left: string, right: string, leftLabel: string, rightLabel: string) {
  return (
    <div className={styles.penguins}>
      {[[left, leftLabel], [right, rightLabel]].map(([file, label]) => (
        <div key={file}>
          <img src={ART + file + '.webp'} alt="" width="560" height="490" loading="lazy" />
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

export function DiagramFeatures() {
  const { t } = useTranslation();
  const { locale } = useSitePage();
  // The new editorial copy is being reviewed in English. Keep the current localized introductions.
  const english = locale === 'en';
  const folded = t('site:diagrams.foldedLabel', 'Layers together');
  const spread = t('site:diagrams.spreadLabel', 'Layers spread');
  const simAlt = t('site:diagrams.simulateAlt', 'The box partway through a simulated fold, with the fold slider set to 56%.');
  const simulation = [
    { amount: 0, caption: 'Start with the sheet open so the folder can locate the creases.' },
    { amount: 25, caption: 'The side flaps begin to rise. A shallow angle shows which parts move first.' },
    { amount: 56, caption: 'Halfway through the fold, the side flaps lift away from the center panel.' },
    { amount: 75, caption: 'The colored underside comes into view as the flaps swing inward.' },
    { amount: 100, caption: 'The last position gives the reader a shape to check before moving on.' },
  ];

  return (
    <>
      <DiagramFeature
        feature="diagrams-spread"
        title={t('site:diagrams.spreadTitle', 'Pose the folded figure')}
        body={english
          ? 'When several layers meet at a point, “lift the flap” can be hard to follow. Choose the side your reader will be holding, then spread the layers just enough to show which edge to pick up.'
          : t('site:diagrams.spreadBody', 'In Pose, choose which side of the folded paper to show. Spread the layers apart to reveal a hidden flap, then adjust the spacing and direction until the next fold is clear.')}
        credit={<PenguinCredit />}
        views={[
          { label: 'Layer spacing', picture: penguins('folded', 'spread', folded, spread),
            caption: 'Look beneath the penguin’s flipper. Spreading the layers brings its lower edge into view.' },
          { label: 'Viewing angle', picture: penguins('penguin-front', 'folded', 'Front view', 'Three-quarter view'),
            caption: 'From the front you can see the face. Turning the same model shows how the flipper sits against the body.' },
        ]}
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
        feature="diagrams-simulate" reverse slider initial={2}
        title={t('site:diagrams.simulateTitle', 'Capture a simulated fold')}
        body={english
          ? 'Sometimes the missing instruction is the moment between two drawings. Scrub through the fold, turn the paper until the motion is clear, and save that position as its own step.'
          : t('site:diagrams.simulateBody', 'Move the fold slider until the paper is halfway through a fold. Turn the view and save that moment as a diagram step.')}
        views={simulation.map(({ amount, caption }) => ({
          label: amount + '%', caption,
          picture: picture(amount === 56 ? 'simulate' : 'simulate-' + amount, amount === 56 ? simAlt : 'Box simulation at ' + amount + '% folded.'),
        }))}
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
