/**
 * A 3D turn's words (`implementation-plans/fold-3d-hold-still.md`, section
 * 8): "Rotate: tilt 20° toward the front, 10° toward the right, spin 30°
 * counterclockwise." It names only the parts that turn, and a part's sign
 * says its way: a negative front/back tilts toward the back, a negative
 * left/right toward the left, a negative spin clockwise.
 *
 * - **A 2D turn reads as one.** A turn that is a turn over or a rotation
 *   (`foldTurn3dKind`) says that turn's name, as its Diagram card draws its
 *   symbol: "Turn over, side to side." So does one that is a 2D turn as near
 *   as the words say angles, to a hundredth of a degree (`formatTurnDegrees`):
 *   a part that rounds to 0° is not named.
 * - **Whole sentences (plan D14).** Every mix of parts and ways is a sentence
 *   of its own, one literal `t()` call each, and only the angles are
 *   interpolated, so a language orders the parts as it says them.
 *
 * Pure: no DOM, no store. Literal `t()` keys so the extractor sees them.
 */
import type { TFunction } from 'i18next';
import { formatTurnDegrees } from '../lib/steps/turn';
import { turnName } from '../lib/steps/turnWords';
import { foldTurn3dKind, type FoldTurn3d } from './document/foldSequenceDocument';

/** An angle as the words say it: to a hundredth of a degree. */
function said(degrees: number): number {
  const rounded = Math.round(degrees * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

/** The parts a turn names, each its way or null when it does not turn; and their angles, unsigned. */
interface TurnParts {
  readonly key: string;
  readonly angles: { frontBack: string; leftRight: string; spin: string };
}

function partsOf(turn: FoldTurn3d): TurnParts {
  const tilt = turn.frontBack > 0 ? 'front' : turn.frontBack < 0 ? 'back' : '';
  const lean = turn.leftRight > 0 ? 'Right' : turn.leftRight < 0 ? 'Left' : '';
  const spin = turn.spin > 0 ? 'Ccw' : turn.spin < 0 ? 'Cw' : '';
  const key = `${tilt}${lean}${spin}`;
  return {
    // A key starts lower case, whichever part comes first.
    key: key.charAt(0).toLowerCase() + key.slice(1),
    angles: {
      frontBack: formatTurnDegrees(Math.abs(turn.frontBack)),
      leftRight: formatTurnDegrees(Math.abs(turn.leftRight)),
      spin: formatTurnDegrees(Math.abs(turn.spin)),
    },
  };
}

/** A 3D turn's sentence: a 2D turn's name, or its parts. */
export function turn3dSentence(t: TFunction, turn: FoldTurn3d): string {
  const shown: FoldTurn3d = {
    frontBack: said(turn.frontBack),
    leftRight: said(turn.leftRight),
    spin: said(turn.spin),
  };
  const kin = foldTurn3dKind(shown);
  if (kin) return t('panels:fold.sentence.turn', '{{turn}}.', { turn: turnName(kin, t) });
  const { key, angles } = partsOf(shown);
  switch (key) {
    case 'front':
      return t(
        'panels:fold.sentence.turn3d.front',
        'Rotate: tilt {{frontBack}}° toward the front.',
        angles
      );
    case 'back':
      return t(
        'panels:fold.sentence.turn3d.back',
        'Rotate: tilt {{frontBack}}° toward the back.',
        angles
      );
    case 'ccw':
      return t(
        'panels:fold.sentence.turn3d.ccw',
        'Rotate: spin {{spin}}° counterclockwise.',
        angles
      );
    case 'cw':
      return t('panels:fold.sentence.turn3d.cw', 'Rotate: spin {{spin}}° clockwise.', angles);
    case 'frontLeft':
      return t(
        'panels:fold.sentence.turn3d.frontLeft',
        'Rotate: tilt {{frontBack}}° toward the front, {{leftRight}}° toward the left.',
        angles
      );
    case 'frontRight':
      return t(
        'panels:fold.sentence.turn3d.frontRight',
        'Rotate: tilt {{frontBack}}° toward the front, {{leftRight}}° toward the right.',
        angles
      );
    case 'backLeft':
      return t(
        'panels:fold.sentence.turn3d.backLeft',
        'Rotate: tilt {{frontBack}}° toward the back, {{leftRight}}° toward the left.',
        angles
      );
    case 'backRight':
      return t(
        'panels:fold.sentence.turn3d.backRight',
        'Rotate: tilt {{frontBack}}° toward the back, {{leftRight}}° toward the right.',
        angles
      );
    case 'frontCcw':
      return t(
        'panels:fold.sentence.turn3d.frontCcw',
        'Rotate: tilt {{frontBack}}° toward the front, spin {{spin}}° counterclockwise.',
        angles
      );
    case 'frontCw':
      return t(
        'panels:fold.sentence.turn3d.frontCw',
        'Rotate: tilt {{frontBack}}° toward the front, spin {{spin}}° clockwise.',
        angles
      );
    case 'backCcw':
      return t(
        'panels:fold.sentence.turn3d.backCcw',
        'Rotate: tilt {{frontBack}}° toward the back, spin {{spin}}° counterclockwise.',
        angles
      );
    case 'backCw':
      return t(
        'panels:fold.sentence.turn3d.backCw',
        'Rotate: tilt {{frontBack}}° toward the back, spin {{spin}}° clockwise.',
        angles
      );
    case 'leftCcw':
      return t(
        'panels:fold.sentence.turn3d.leftCcw',
        'Rotate: tilt {{leftRight}}° toward the left, spin {{spin}}° counterclockwise.',
        angles
      );
    case 'leftCw':
      return t(
        'panels:fold.sentence.turn3d.leftCw',
        'Rotate: tilt {{leftRight}}° toward the left, spin {{spin}}° clockwise.',
        angles
      );
    case 'rightCcw':
      return t(
        'panels:fold.sentence.turn3d.rightCcw',
        'Rotate: tilt {{leftRight}}° toward the right, spin {{spin}}° counterclockwise.',
        angles
      );
    case 'rightCw':
      return t(
        'panels:fold.sentence.turn3d.rightCw',
        'Rotate: tilt {{leftRight}}° toward the right, spin {{spin}}° clockwise.',
        angles
      );
    case 'frontLeftCcw':
      return t(
        'panels:fold.sentence.turn3d.frontLeftCcw',
        'Rotate: tilt {{frontBack}}° toward the front, {{leftRight}}° toward the left, spin {{spin}}° counterclockwise.',
        angles
      );
    case 'frontLeftCw':
      return t(
        'panels:fold.sentence.turn3d.frontLeftCw',
        'Rotate: tilt {{frontBack}}° toward the front, {{leftRight}}° toward the left, spin {{spin}}° clockwise.',
        angles
      );
    case 'frontRightCcw':
      return t(
        'panels:fold.sentence.turn3d.frontRightCcw',
        'Rotate: tilt {{frontBack}}° toward the front, {{leftRight}}° toward the right, spin {{spin}}° counterclockwise.',
        angles
      );
    case 'frontRightCw':
      return t(
        'panels:fold.sentence.turn3d.frontRightCw',
        'Rotate: tilt {{frontBack}}° toward the front, {{leftRight}}° toward the right, spin {{spin}}° clockwise.',
        angles
      );
    case 'backLeftCcw':
      return t(
        'panels:fold.sentence.turn3d.backLeftCcw',
        'Rotate: tilt {{frontBack}}° toward the back, {{leftRight}}° toward the left, spin {{spin}}° counterclockwise.',
        angles
      );
    case 'backLeftCw':
      return t(
        'panels:fold.sentence.turn3d.backLeftCw',
        'Rotate: tilt {{frontBack}}° toward the back, {{leftRight}}° toward the left, spin {{spin}}° clockwise.',
        angles
      );
    case 'backRightCcw':
      return t(
        'panels:fold.sentence.turn3d.backRightCcw',
        'Rotate: tilt {{frontBack}}° toward the back, {{leftRight}}° toward the right, spin {{spin}}° counterclockwise.',
        angles
      );
    case 'backRightCw':
      return t(
        'panels:fold.sentence.turn3d.backRightCw',
        'Rotate: tilt {{frontBack}}° toward the back, {{leftRight}}° toward the right, spin {{spin}}° clockwise.',
        angles
      );
    default:
      // Left/right alone is a rotation, said above; no part at all turns by less than the words say.
      return t('panels:fold.sentence.turn3d.slight', 'Rotate slightly.');
  }
}

/** What a 3D turn is called, as the Step pane's Operation row says it. */
export function turn3dLabel(t: TFunction): string {
  return t('panels:fold.words.rotate3d', 'Rotate in 3D');
}

/** A 3D turn in a word, for a badge: the turn card's own title, so a badge and its card agree. */
export function turn3dBadge(t: TFunction): string {
  return t('panels:diagram.turns.cardRotate', 'Rotate');
}
