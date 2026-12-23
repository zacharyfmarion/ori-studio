import { isFestiveSeason } from './festiveSeason';
import type { StartFigureFraming } from './startFigureMesh';
import type { StartFigurePaper } from './startFigurePaper';

/**
 * The models the start screen can show, and which of them are on show when.
 *
 * ## Changing what is on show
 *
 * Edit {@link START_FIGURE_SEASONS} or {@link EVERYDAY_START_FIGURES}. A visit gets one
 * model of the day's list at random, each as likely as the others. A list goes up and
 * comes down by the reader's own calendar, in the desktop app too, and is back the
 * next year.
 *
 * ## Adding a model
 *
 * 1. Describe it in {@link START_FIGURES}, under an id that no model ever had: a
 *    reader's browser can still hold that one's files. The compiler then asks for the
 *    id in `DesignerLinkModel` (`analytics/events.ts`), which counts its links.
 * 2. Fold it into `public/start/` with `scripts/generate-start-figure.mjs`. Its
 *    header has the commands.
 * 3. Stand it up, and save its still picture, on the dev server's
 *    `/start-figure-tuner.html?figure=<id>`.
 * 4. Put its id in a list. `startFigures.test.ts` checks its files.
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
  /**
   * Where the designer offers the model's diagram, and what that site is called. `none`
   * is an answer, not a gap: there is nowhere to send people, or its designer would
   * rather we did not.
   */
  diagram: { site: string; href: string } | 'none';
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
  'woven-heart': {
    designer: { name: 'Neel Origami', href: 'https://www.instagram.com/neel.origami/' },
    // Its designer asked us not to link one.
    diagram: 'none',
    file: 'woven-heart.json',
    still: 'woven-heart.webp',
    // Red and white in every theme, as Danish Christmas hearts are.
    paper: { front: '#ffffff', back: '#c62f3b', ink: '#6d1a21' },
    // Its back is raw edges, and is not in its file.
    swayDegrees: 25,
    perspective: true,
  },
  penguin: {
    designer: { name: 'Brandon Wong', href: 'https://www.instagram.com/theplantpsychologist' },
    diagram: 'none',
    file: 'penguin.json',
    still: 'crease-pattern-preview.png',
    paper: 'theme',
  },
} satisfies Record<string, StartFigureModel>;

export type StartFigureId = keyof typeof START_FIGURES;

/** Models on show together. */
export type StartFigureList = readonly [StartFigureId, ...StartFigureId[]];

/** The models of a part of the year. No two parts may share a day. */
export const START_FIGURE_SEASONS: readonly {
  isOn: (date: Date) => boolean;
  figures: StartFigureList;
}[] = [{ isOn: isFestiveSeason, figures: ['christmas-tree-card', 'woven-heart'] }];

/** The models of every other day. */
export const EVERYDAY_START_FIGURES: StartFigureList = ['penguin'];

/** The models on show on a day, by the reader's own calendar. */
export function startFiguresOn(date: Date): StartFigureList {
  return START_FIGURE_SEASONS.find(({ isOn }) => isOn(date))?.figures ?? EVERYDAY_START_FIGURES;
}

/** The model for a visit, from its date and a random number in `[0, 1)`. */
export function pickStartFigure(date: Date, random: number): StartFigureId {
  const figures = startFiguresOn(date);
  return figures[Math.floor(random * figures.length)] ?? figures[0];
}

/** How a model is framed, as `StartFigureMesh` takes it. */
export function startFigureFraming({
  perspective,
  swayDegrees,
}: StartFigureModel): StartFigureFraming {
  return {
    perspective,
    sway: swayDegrees === undefined ? undefined : (swayDegrees * Math.PI) / 180,
  };
}
