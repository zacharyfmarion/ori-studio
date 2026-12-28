# The Christmas Tree Card on the home screen

## Goal

- The start screen's 3D figure is the finished Christmas Tree Card, standing
  open, instead of the penguin. It is the last picture of its designer's
  diagram, and it links to the diagram on Ko-fi.
- The card is always green, whatever theme the reader uses.
- Putting another model on the home screen, or rotating between several, is a
  line or two in one file.
- The home page looks festive over the holidays, and stops by itself.

## Approach

### One registry of models

`components/start/startFigures.ts` lists every model the start screen can show:
who designed it and where they want readers sent, the file to draw, the colours,
and how it is shown. `START_FIGURE_ROTATION` names the ones in use, and a visit
gets one of them at random. The tree card is alone in it for now. The penguin
stays registered, so bringing it back is adding its id to that list.

What depends on the folded geometry (which way up it stands) stays in the
generated file, because the designs' sources are not in the repository. What is
a choice about the page (colours, sway, perspective) is in the registry, where
anyone can change it.

- **Colours** are the theme's (the penguin) or fixed (the card: the green of its
  designer's diagram, on white).
- **Movement.** The penguin turns all the way round. Only the card's front has
  anything on it, and a full turn showed a blank white rectangle for more than
  half its time, so the card sways 12° either side of its best view. A drag still
  turns it all the way round. A swaying figure turns about the middle of what
  shows rather than about its own centre, which for an open card is on one cover.
- **Perspective.** The penguin is drawn without any. Seen level and without
  perspective, an open card is a flat rectangle, so the card is drawn with the
  perspective the rest of the app uses for folded paper. Close to edge-on, that
  makes which side of a sheet shows a question of where the eye is and not only
  of which way it looks, so the figure works that out for itself
  (`skinsSeenFrom`).

### Only what the eye can see is published

The generator used to store the kernel's whole answer: every hidden layer, every
fold angle, and by now the flat crease pattern too. A crease pattern can be
rebuilt from that, and these are other people's designs. It now stores the
drawn surface only, as `folded3dMesh` builds it. The file is smaller, and the
browser no longer has to build the mesh.

A fold whose paper turns away behind it is where the figure ends, and is written
so that it is always drawn. Without that the card had no spine on a light theme.

The penguin's file has a new name as well as a new format. The service worker
answers with the copy it has while it fetches the next, and the old file under
the same name is one the new reader refuses.

### Festive

A string of lights and folded-paper ornaments across the top of the first
screenful, and paper snow falling behind it. CSS and three small SVGs, no script
per frame, `aria-hidden`, no pointer events, still under reduced motion. The
colours are the paper's own and hold on light and dark themes alike. There is no
greeting: nothing to translate, and nothing that suits one reader's holiday only.

It is up from 1 December to 6 January by the reader's own date
(`isFestiveSeason`), because the desktop app ships this same screen and an old
build should not hang lights in March. The prerendered copy cannot know the
date, so it is written with the trim `hidden` and the static paint's body script
reveals it. The live page asks the same function, so the two agree.

### Not in this change

- The card itself has no season. It stays until the rotation list changes.
- `folded3dDrawPasses`, the shared rule for which side of a sheet shows, is left
  alone. The app falls back on it for its own 3D figures, on screen and in
  exported pictures, and those have to keep agreeing.

## Affected Areas

- `apps/web/src/components/start/`: the registry, credit, colours, movement,
  mesh, file format, and the festive trim
- `apps/web/src/components/StartScreen.tsx`, `routing/WelcomeRoute.tsx`,
  `seo/StaticLanding.tsx`, `seo/staticPaintBody.ts`
- `apps/web/src/App.css`: the credit's rules leave for a module
- `apps/web/src/site/pages/`: the diagrams page's penguin credit and the folding
  page's card read the registry
- `apps/web/public/start/`: the card's file and still, the penguin's file again
  in the new format
- `scripts/generate-start-figure.mjs`, `apps/web/start-figure-tuner.html`,
  `scripts/static-paint-check.mjs`
- `common` strings in nine languages
- `apps/web/src/analytics/`, `docs/analytics.md`: designer links say which model
  and which page

## Checklist

- [x] Registry, rotation and credit; the diagrams and folding pages read them
- [x] Fixed colours, sway and perspective, with the penguin's look unchanged
- [x] Generator stores the drawn surface only; penguin regenerated and compared
- [x] Tree card file and still picture
- [x] Festive trim, its season, and the static first paint
- [x] Strings translated; analytics event and docs
- [x] Tuner works for any registered model
- [x] Lint, typecheck, unit tests, i18n check, format check
- [x] Production build: landing budget, static first paint, WebKit lane
- [x] Before and after in dark and light, desktop and phone
