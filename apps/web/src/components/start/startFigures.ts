import type { StartFigurePaper } from './startFigurePaper';

/**
 * The models the start screen can show, and which of them it shows now.
 *
 * ## Changing what is on show
 *
 * Edit {@link START_FIGURE_ROTATION}. With one model in it, every visit gets
 * that one; with several, each visit gets one of them at random.
 *
 * ## Adding a model
 *
 * 1. Fold it into `public/start/` with `scripts/generate-start-figure.mjs`. Its
 *    header has the commands.
 * 2. Describe it in {@link START_FIGURES}. The compiler then asks for its id in
 *    `DesignerLinkModel` (`analytics/events.ts`), which counts its links.
 * 3. Stand it up, and save its still picture, on the dev server's
 *    `/start-figure-tuner.html?figure=<id>`.
 * 4. Put its id in the rotation. `startFigures.test.ts` checks its files.
 *
 * The models are other people's designs. Ask before showing one, credit its
 * designer here, and keep its crease pattern out of the repository.
 */

export interface StartFigureModel {
  designer: {
    name: string;
    /** Their own page, linked from their name. */
    href?: string;
  };
  /** Where the designer offers the model's diagram, and what that site is called. */
  diagram?: { site: string; href: string };
  /** What `generate-start-figure.mjs` wrote, under `public/start/`. */
  file: string;
  /** Shown instead where the 3D figure cannot run, under `public/start/`. */
  still: string;
  /** Its own colours, or `theme` to follow the reader's. */
  paper: StartFigurePaper;
  /**
   * How far it sways either side of the view it rests at. Without it, it turns
   * all the way round, which suits a model with something to see on every side.
   */
  swayDegrees?: number;
  /**
   * Draw it in the app's perspective rather than with none. A model that is
   * mostly flat sheets needs it: seen level and without, an open card is a
   * rectangle.
   */
  perspective?: boolean;
}

export const START_FIGURES = {
  'christmas-tree-card': {
    designer: { name: 'FoxInTheClouds' },
    diagram: { site: 'Ko-fi', href: 'https://ko-fi.com/s/d2bcfb8ed8' },
    file: 'christmas-tree-card.json',
    still: 'christmas-tree-card.webp',
    // The green of its designer's diagram, in every theme.
    paper: { front: '#77ab56', back: '#ffffff', ink: '#364d27' },
    // Only its front has anything on it, so it never turns its back by itself.
    swayDegrees: 12,
    perspective: true,
  },
  penguin: {
    designer: { name: 'Brandon Wong', href: 'https://www.instagram.com/theplantpsychologist' },
    file: 'penguin.json',
    still: 'crease-pattern-preview.png',
    paper: 'theme',
  },
} satisfies Record<string, StartFigureModel>;

export type StartFigureId = keyof typeof START_FIGURES;

/** The models in use, one per visit. The first is the one the prerendered page credits. */
export const START_FIGURE_ROTATION: readonly [StartFigureId, ...StartFigureId[]] = [
  'christmas-tree-card',
];

/** The model for a visit, from a random number in `[0, 1)`. */
export function pickStartFigure(
  random: number,
  rotation: readonly [StartFigureId, ...StartFigureId[]] = START_FIGURE_ROTATION
): StartFigureId {
  return rotation[Math.floor(random * rotation.length)] ?? rotation[0];
}
