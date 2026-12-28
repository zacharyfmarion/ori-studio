# Home screen models: the woven heart, and lists by season

## Goal

- Neel Origami's woven heart is on the home screen beside the Christmas Tree Card,
  and a visit shows one of the two with an equal chance.
- The penguin comes back on 2 January by itself.
- The name under a model is always its designer's, also for a visitor whose
  browser has kept files from an earlier version of the site.
- Designs for a season arrive as a list: files, names, links and dates. They go
  up and come down by themselves.

## How the wrong name got there

"Designed by …" had a name written into the sentence. Text files keep one
address from version to version, and the service worker answers with the copy it
has while it fetches the next. So a returning visitor ran the new code, with the
card, over the old text, with the penguin's designer.

#843 gave that sentence a new key and takes the name from the model's entry. Two
gaps of the same kind are left:

- any other text whose meaning changes under its key is shown wrong once;
- a model file replaced under its old name is drawn once under the new credit.

## Approach

Two pull requests. The first puts the heart up, with the dates that take it down
again, and closes the second gap. The second closes the first gap, and makes a
list of designs quick to add.

### 1. The woven heart

What folding it showed:

- **The layer order has to be chosen.** The pattern folds flat in 21 valid layer
  orders, which make six different pictures. Order 4 is the clean 3 × 3 weave.
  Order 1, which the generator takes unless told otherwise, has a red tab across
  one of the white squares.
- **It needs layer spread.** Flat, the weave looks printed. At a spread of 10 the
  strips lift off each other. The app's own slider is at 4 when it says 100%, which
  hardly shows at this size.
- **It needs the app's layer-aware drawing.** The home screen draws with a depth
  buffer alone, and spread layers touch: a white corner came through the red tip.
  `FoldedMeshSource` draws it correctly. It adds 8.1 KB (brotli) to the code that is
  fetched once the page is idle, and a frame takes 1.2 ms, or 1.8 on a processor
  slowed down six times: about what the penguin takes.
- **How far it turns decides how much of the design is published.** Only paper
  that shows goes in a model's file. For the heart that is 52% of it up to 45°
  either side, and far more if it can be turned all the way round. The back is raw
  edges and not worth turning to, so the heart sways 25° either side and a drag
  stops at 45°.
- **Leaving the rest out changes nothing on screen.** At the size it has on a sharp
  screen, the heart differs from the whole model as the app draws it in about 20 of
  135,600 pixels, all of them the soft edge of a crease line.

The changes:

- **Generator.** `generate-start-figure.mjs` reads a `.cp` through the kernel's own
  importer, and takes `--spread` and `--turn`. With them it opens the layers with the
  solver behind the app's Spread, cuts each one along the outlines of the others, and
  keeps the pieces that show from some angle in that range under the home screen's
  own camera (`startFigureLayers.ts`). At the angles in between it checks that each
  layer shows as much as it does in the whole model, and writes nothing if not.
- **Pieces of a layer have the same corners along the edge they share.** Without that,
  rounding moves one edge off the other by a hair, and specks of what is behind
  twinkle in plain paper as the figure turns.
- **File.** A spread model is version 5. Version 4 is still read: a new version
  for the two files there are would show returning visitors a still picture once.
- **Drawing.** `FoldedMeshSource` takes a visible canvas as well as an offscreen
  one, and `StartFigureMesh` uses it for a version 5 file. No second copy of the
  drawing code.
- **Turning.** Where a drag stops is in the file (`view.turn`), because it is where the
  file runs out of paper. Without it a model goes all the way round, as the card and
  the penguin do.
- **Entry.** `woven-heart`: Neel Origami, linked to their Instagram page; white in
  front and red behind, with a dark red for the lines; no diagram. `diagram` becomes a
  link or `'none'`, so that a designer's wish not to have it linked is written down and
  does not look like something forgotten.

Checks on the name:

- Each model file says which model it is, and the page does not draw a file that
  names another. An old file that names none is still drawn.
- The files are named after the entry's id, and an id is never used for a second
  design. The penguin's still keeps its old name.
- A test over all nine languages: no `startFigure` text names a designer.
- The prerendered page credits nobody. It is built before anyone knows the date or
  the pick, and named the first model of the rotation.

### 2. Lists by season

`startFigures.ts` has lists in place of the one rotation:

```ts
export const START_FIGURE_SEASONS = [
  { isOn: isFestiveSeason, figures: ['christmas-tree-card', 'woven-heart'] },
];
export const EVERYDAY_START_FIGURES = ['penguin'];
```

- Every model in the list of the day has the same chance. The day is the visitor's
  own, as it is for the decorations, which go by the same rule: 1 December to
  1 January.
- When no season is on, the everyday list is.
- A list comes back the next year until somebody changes it. The desktop app does
  all of this without an update.
- Tests: every day of the year has a list with a model in it, and no two seasons
  share a day.
- With the second list comes `easter(n)`, which counts days from Easter Sunday, worked
  out for the year (28 March in 2027).

### 3. Old text never meets new code

At build time the text files and the model files get names made from their
content and move under `/assets/`, like the app's own code
(`assets/common-ja-3f9c2a1b.json`). The code asks for the names it was built
with, so it can only get its own text and its own models.

- The service worker does not change. Files under `/assets/` are already kept for
  good, dropped when a new build no longer has them, and uploaded before the page
  that names them.
- A repeat visit stops asking for every text file again.
- The plain addresses stay for tabs that are still running an older build.
- The table of names adds about 1 KB to the landing's first load, which is about
  7 KB under its limit.
- The desktop app has no service worker and keeps the plain files.

**The check.** The WebKit lane that CI already runs gets one more step: a visitor
who comes back with an old text file that has the wrong name in it, and an old
model file. Both models are picked in turn, and the name has to be the one of the
model that is drawn. It has to fail before the change above and pass after it.

### 4. From a list to the home screen

What is handed over, for each design: the file (`.cp`, `.fold` or `.osf`), the
designer's name and a link for them, that they agreed, and a link to their
diagram or that they do not want one. Colours if they matter. For the list: its
dates.

`scripts/home-screen-model.mjs`, with the generator inside it:

1. `look <file>` folds it and draws every layer order that looks different, front
   and back, numbered, on one sheet.
2. `make <file> --id … --order … ` writes the model file and takes the still from
   the drawn model. Today the still is saved by hand.
3. `preview` draws the real home screen with each model of a list, credit
   included. Those pictures are approved before anything goes live, so a wrong
   name is seen by a person as well.

`.agents/skills/home-screen-models/` says all this for the agent who gets the
list, with the rule that a design's own file never enters the repository.

### Not in this change

- The pictures on the landing pages have the same gap for returning visitors. The
  rule until then: a picture that changes whose work it shows gets a new name.
- Standing a model up stays a matter of eye, in `start-figure-tuner.html`.

## Affected Areas

- `apps/web/src/components/start/`: registry and lists, file format, drawing,
  turning, credit
- `apps/web/src/paper3d/`: a visible canvas, and types that ask for no more of a mesh
  than they use
- `apps/web/public/start/`: the heart's file and still; the other two files name their
  model
- `scripts/generate-start-figure.mjs`, later `scripts/home-screen-model.mjs`;
  `crates/oristudio-cp/examples/`: `.cp` input
- `apps/web/src/routing/WelcomeRoute.tsx`, `apps/web/src/seo/StaticLanding.tsx`,
  `scripts/static-paint-check.mjs`
- `apps/web/src/analytics/events.ts`, `docs/analytics.md`: the new model
- Second pull request: `apps/web/vite.config.ts`, `apps/web/src/i18n/index.ts`,
  `scripts/webkit-pwa-check.mjs`, `.agents/skills/home-screen-models/`

## Checklist

First pull request, the heart and its dates:

- [x] Generator: `.cp` input, `--spread`, `--turn`, only the paper that shows, and
      its own check
- [x] Version 5 files read and drawn; the card and the penguin unchanged to the
      pixel
- [x] A drag stops where the file runs out of paper
- [x] The heart's file, still and entry
- [x] Lists by season: the holiday models from 1 December to 1 January, the penguin
      on every other day; the decorations go by the same dates
- [x] A file names its model; no designer's name in any language's text; `diagram`
      is a link or `'none'`; the prerendered page credits nobody
- [x] Analytics type and docs
- [x] Home screen in light and dark, desktop and phone; WebKit; the still where
      there is no WebGL2

Second pull request, before the next list:

- [ ] Text and model files named by content
- [ ] Returning visitor in the WebKit lane, failing before and passing after
- [ ] `easter(n)`
- [ ] `look`, `make` and `preview`; the card, the heart and the penguin made again
      with them and compared
- [ ] The skill
