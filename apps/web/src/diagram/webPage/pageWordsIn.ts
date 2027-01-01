/**
 * What an exported page says, in the language its author has the app in. The page
 * fills in the names in braces itself (`page/pageWords.ts`).
 */
import type { TFunction } from 'i18next';
import type { PageWords } from './page/pageWords';

/** Each of them as it stands in the page's words. */
const LATER = Object.fromEntries(
  ['number', 'total', 'words', 'percent'].map((name) => [name, `{${name}}`])
);

export function pageWordsIn(t: TFunction): PageWords {
  return {
    steps: t('dialogs:webPage.page.steps', 'Steps'),
    step: t('dialogs:webPage.page.step', 'Step {{number}}', LATER),
    stepWords: t('dialogs:webPage.page.stepWords', 'Step {{number}}: {{words}}', LATER),
    stepOf: t('dialogs:webPage.page.stepOf', 'Step {{number}} of {{total}}', LATER),
    view: t('dialogs:webPage.page.view', 'View'),
    close: t('dialogs:webPage.page.close', 'Close'),

    start: t('dialogs:webPage.page.start', 'Start folding'),
    continueFrom: t('dialogs:webPage.page.continueFrom', 'Continue from step {{number}}', LATER),
    startOver: t('dialogs:webPage.page.startOver', 'Start over'),
    next: t('dialogs:webPage.page.next', 'Next'),
    previous: t('dialogs:webPage.page.previous', 'Previous'),
    madeWith: t('dialogs:webPage.page.madeWith', 'Made with <a>Ori Studio</a>'),

    play: t('dialogs:webPage.page.play', 'Play this step'),
    pause: t('dialogs:webPage.page.pause', 'Pause'),
    before: t('dialogs:webPage.page.before', 'Before'),
    after: t('dialogs:webPage.page.after', 'After'),
    howFolded: t('dialogs:webPage.page.howFolded', 'How far this step is folded'),
    folded: t('dialogs:webPage.page.folded', '{{percent}}% folded', LATER),
    repeat: t('dialogs:webPage.page.repeat', 'Repeat'),
    repeatEach: t('dialogs:webPage.page.repeatEach', 'Repeat each step'),
    isPicture: t('dialogs:webPage.page.isPicture', 'This step is a picture'),

    dragToTurn: t('dialogs:webPage.page.dragToTurn', 'Drag to turn'),
    resetView: t('dialogs:webPage.page.resetView', 'Reset view'),
    otherSide: t('dialogs:webPage.page.otherSide', 'Other side'),

    pattern: t('dialogs:webPage.page.pattern', 'Crease pattern'),
    noPattern: t('dialogs:webPage.page.noPattern', 'No crease pattern for this step'),
    patternFolds: t(
      'dialogs:webPage.page.patternFolds',
      '<m>Mountain</m> and <v>valley</v> folds.'
    ),
    patternBright: t('dialogs:webPage.page.patternBright', 'This step’s are bright.'),
    swap: t('dialogs:webPage.page.swap', 'Swap the model and the crease pattern'),

    animations: t('dialogs:webPage.page.animations', 'Animations'),
    speed: t('dialogs:foldVideo.speed', 'Speed'),
    speeds: {
      slow: t('dialogs:foldVideo.speedSlow', 'Slow'),
      normal: t('dialogs:foldVideo.speedNormal', 'Normal'),
      fast: t('dialogs:foldVideo.speedFast', 'Fast'),
      custom: t('dialogs:foldVideo.speedCustom', 'Custom'),
    },
    ownSpeed: t('dialogs:foldVideo.rate', 'Custom speed'),

    paperColor: t('dialogs:webPage.page.paperColor', 'Paper color'),
    paperColors: {
      drawn: t('dialogs:webPage.page.asDrawn', 'As drawn'),
      red: t('dialogs:webPage.page.red', 'Red'),
      orange: t('dialogs:webPage.page.orange', 'Orange'),
      yellow: t('dialogs:webPage.page.yellow', 'Yellow'),
      green: t('dialogs:webPage.page.green', 'Green'),
      blue: t('dialogs:webPage.page.blue', 'Blue'),
      purple: t('dialogs:webPage.page.purple', 'Purple'),
      black: t('dialogs:webPage.page.black', 'Black'),
    },

    layers: t('dialogs:webPage.page.layers', 'Layers'),
    reset: t('dialogs:common.reset', 'Reset'),
    resetLayers: t('dialogs:webPage.page.resetLayers', 'Reset this step’s layers'),
    flat: t('dialogs:webPage.page.flat', 'Flat'),
    apart: t('dialogs:webPage.page.apart', 'Apart'),
    howApart: t('dialogs:webPage.page.howApart', 'How far apart the layers are'),
    spreadBy: t('panels:diagram.pose.spreadKind', 'Spread by'),
    spreads: {
      connected: t('panels:diagram.pose.spreadKindConnected', 'Default'),
      affine: t('panels:diagram.pose.spreadKindAffine', 'Affine'),
      depth: t('panels:diagram.pose.spreadKindDepth', 'Depth'),
    },
    ways: {
      connected: t('dialogs:webPage.page.wayDefault', 'Near layers move toward the dot.'),
      affine: t('dialogs:webPage.page.wayAffine', 'Layers open along the line.'),
      depth: t('dialogs:webPage.page.wayDepth', 'Deeper layers show toward the dot.'),
    },
    whichWay: t('dialogs:webPage.page.whichWay', 'Which way the layers open'),
    keepStill: t('panels:diagram.pose.spreadKeep', 'Keep still'),
    top: t('panels:diagram.pose.spreadKeepTop', 'Top'),
    bottom: t('panels:diagram.pose.spreadKeepBottom', 'Bottom'),
    affineCredit: t('panels:diagram.pose.affineCredit', 'Affine distortion by Kei Morisue'),
    oneLayer: t('dialogs:webPage.page.oneLayer', 'There is only one layer here.'),
    noLayers: t('dialogs:webPage.page.noLayers', 'This step is a picture.'),
  };
}
