# Export a diagram as a web page

Status: built, 2026-12-31: the player, the page, the "Web page" tab, and the Video tab's
bright folds. What is left is at the end of the checklist. "The prototype" below is the
page that the design was tried on first; none of its code is in the app.

## Goal

The Diagram's export window gets a "Web page" tab beside Video. It saves one `.html`
file that shows the diagram one step at a time, to someone who is folding the model:

- They see each step as its author drew it, and can play the fold or drag it from
  before to after.
- They can turn the model, zoom in, and look behind it.
- They can open the layers further than the author did, or in another way.
- They can have the crease pattern beside the model.
- It works on a phone as well as on a computer, without an account, without Ori Studio
  and without a connection.

## Approach

### The page

**A cover, then one step at a time.** The cover shows the finished model, the title,
the note, the credits and "Start folding", or "Continue from step 12" for someone who
comes back. Then, from top to bottom:

1. A header: the title, "Step 12 of 28", and one button, View.
2. The strip of steps: small pictures, the current one framed. A turn of the model is a
   narrow card with its symbol, and plays by itself when you arrive going forward.
3. The model, as large as the space allows.
4. The step's number and words. Their room is the same on every step, so that nothing
   moves from one to the next.
5. Play, the slider from Before to After, Repeat and speed (1×, ½×, ¼×).
6. Previous and Next. Next finishes the fold, then goes on. Previous unfolds back.

**The slider.** At Before, the picture is exactly the author's, arrows included. As it
moves, the arrows fade and the paper folds. A step of several folds has a mark between
them. What a step can do depends on what is known of it:

| The step | What it gets |
| --- | --- |
| Its fold can be shown | Play and the slider |
| No good motion is known (the video cuts here too) | A Before / After switch |
| Nothing is folded in it | No slider |
| A picture only: an upload, or a model posed in 3D | "This step is a picture" |

**Turning.** Drag to turn, also while it plays; the wheel or two fingers zoom. "Other
side" shows the back. "Reset view" appears once the view has changed. The author's view
comes back at each step.

**View options are in a sidebar, never over the model.**

- At 1001 px and wider: a sidebar at the right, open from the start. View hides it.
- Below that: a drawer from the right, closed until View is pressed. The model moves
  into the space beside it, so that you see what you change. The ✕, a tap outside or
  Escape closes it. Nothing of it is on a phone's screen while it is closed.

It holds, in this order: the Crease pattern switch; Paper color, eight of them, with
the page's own colors following the paper; and Layers.

**Layers.**

- A slider from Flat to Apart.
- "Spread by": Default, Affine or Depth, the app's three kinds, each with a round pad
  for its direction. Affine also has "Keep still": Top or Bottom, and the credit the app
  shows for it.
- "As drawn" goes back to the author's, and is there only when something has changed.
- Changing how far keeps each step's own way of spreading. Changing the way applies to
  every step. Both stay from step to step.
- Layers close before the paper moves and open again once it lies still.
- Marks go with the layer they are on. A close-up keeps its subject in its circle.

**The model keeps clear of what lies over the stage.** With the drawer out, or the small
crease pattern in the corner, it is placed in the part that is left, as if that were all
there is. Every picture of a step, moving or still, is placed by that one rule, so that
nothing jumps from one to the other.

**Brought closer, it stays sharp.** A picture is made half as fine again as all of it
shows. Once nothing has moved for a moment, the part on the stage is made anew as fine as
it is there, which is never more pixels than the stage has. The paper's own lines grow
with it, as those of a picture do.

**The crease pattern** is beside the model on a computer. On a phone it is a small tile
that swaps places with the model at a tap. The folds a step makes are bright from Before
through After, so also while they move. A step that makes none, such as a turn, has a pale
pattern.

**While folding.** The screen stays on where the browser allows it. The page remembers
the step. `#step-12` in the address opens that step. Keys: ← → to go, Space to play,
F for the other side, C for the crease pattern, R to reset the view, V for View. A key
that is held goes through the steps and stops at the last one.

**Browsers.** Safari 15.4, Chrome and Edge 105, Firefox 110, and later ones: whoever folds
may have an older phone than the author. Those versions were not at hand to try. What the
oldest do not know (`inert`, container queries) the page does without.

### One file, with everything in it

The page's code and styles are 240 KB, and the rest is the model. Hosting them would save
those 240 KB, and in return the file would need a connection, stop working if the
address ever changes, and break when an old file meets a new player. So the player goes
in the file.

Measured with the tab, layers included (none of these holds an uploaded photo, which would
add its own size):

| Diagram | Steps | Move | Cut | Nothing to fold | Picture | Most panels | File | Sent compressed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Frog base | 16 | 15 | 0 | 1 | 0 | 20 | 340 KB | 142 KB |
| Heart | 17 | 16 | 0 | 1 | 0 | 37 | 331 KB | 137 KB |
| Example crane | 28 | 12 | 6 | 6 | 4 | 52 | 584 KB | 225 KB |
| An animal | 30 | 15 | 14 | 1 | 0 | 214 | 1.3 MB | 494 KB |
| A complex animal | 65 | 22 | 32 | 7 | 4 | 314 | 2.2 MB | 1.1 MB |

The page asks for nothing from the network, and runs no script but its own, which the file
names by its hash: nothing that an author wrote or uploaded can become code. A content
security policy in the file makes both a rule rather than a habit. What an author wrote is
escaped as well.

### On an iPhone, a file that is sent shows only pictures

iOS opens an `.html` file from Files in its preview, which runs no scripts. Tried in the
iPhone 17 simulator with iOS 26.2; the preview in Messages and Mail is believed to be
the same one, and was not tried. So:

- The step pictures and words are in the page as plain markup, and the player takes its
  strip from them. Where no script runs, the file is an ordinary diagram to scroll
  through, with a line saying where the rest works. This costs almost nothing, because
  those pictures are in the file anyway.
- The full page on a phone needs an address: the author's own site or any free host, or
  a link from Ori Studio.

**A link from Ori Studio is a later step of its own**, showing the same page. The share
links for crease patterns cannot carry it as they are: they take 64 KB, and a model
needs from 0.1 to over 1 MB. It needs its own storage, a size limit, and a way to take a
page down.

### How it is made

The video export already works out everything that moves. The page plays it back.

1. **Read** the diagram with `diagram/video/diagramVideoReader.ts`, as the Video tab
   does. Each fold comes from the engine as plain arrays, so the page needs neither the
   engine nor any wasm.
2. **Record the layers** of every flat picture, before and after its fold:
   - Default needs the solver in `packages/layer-spread`, so the export runs it once for
     each picture and stores the result: each corner's height, its distance from the two
     reference planes, and its shift. The page only multiplies. This took 1.4 s for the
     crane's 31 pictures and 5.7 s for 77 pictures of up to 314 panels.
   - Affine needs only the layer that is held still. That cannot be told from the
     engine's state alone, so the export takes the candidate that gives back the
     author's drawn picture, and stores it as a place on the sheet.
   - Depth needs how far each corner goes at the full amount, from either side.
3. **Record what each mark is on**, as a place on the sheet and which layer there, by the
   rule in `diagram/annotate/annotationCarry.ts`. Lines need two additions to it: an end
   drawn along a paper edge goes with that edge, and an end drawn past the paper goes by
   where the line leaves it. The order of the layers comes from the fold's own state,
   never from the solved heights: layers of one flap share edges, and those do not rank.
4. **Find the paper in each picture**, so that it follows the reader's color: the picture
   is drawn twice, in its own style and with the paper in two colors that nothing else
   has. What differs between the two, and has one of those, is paper. Gray lines, white
   sides and uploaded pictures keep their colors. An author whose paper is one of those
   two colors exactly (`#c800c8`, `#00c8c8`) keeps it too.
5. **Write the file**: the player, the packed model, the pictures, and a format number.

**Which folds are bright** is for the reader to decide, so that the page and the video
agree (`diagram/video/diagramVideoPattern.ts`). A step drawn from a crease pattern keeps
the pattern of its picture, which is the paper before its fold. The video compared that
pattern with the one before it, so it lit the previous step's folds. Now:

- The step gets the pattern it folds to, the next picture's, with what changes between the
  two bright. The next pattern may be a turned copy of this one: it is laid as the Fold
  engine lays the paper (`recognise/laid.rs`), so that what is bright is what moves.
- Where nothing is folded, the creases it makes are bright. A step can have a crease in
  its picture already, under a line that tells to make it: Automatic Fold Lines has the
  rule for those (`creasesToMake.ts`), and it is used here too.
- A step whose picture is the crease pattern itself shows its own folds, and the step
  before it does not take them. A sheet laid open between two pictures of it folded, only
  to show its creases, folds nothing again.
- A picture halfway through a fold keeps that fold bright.
- A picture with no pattern (an upload, a References card) says nothing of what was
  folded. Nothing is bright in the step before it, and the one after it goes on from the
  last step that has one.
- Steps linked to Fold are right already, and stay as they are: their links keep the
  pattern they fold *to*.
- Next to a turn of the model nothing is bright. Where a diagram shows one pattern all
  through, nobody can tell what each step folds, and it all stays bright.

### One player, for the file and for Ori Studio

Three parts, each used by the one after it:

| Part | What it does | What it may use |
| --- | --- | --- |
| The player, `diagram/player/` | Takes a recorded model and a canvas. Told a step, how far it is folded, the view and the layers, it draws that, and says when something has changed | The app's drawing code. No React, store, engine, translations or analytics |
| The page, `diagram/webPage/page/` | The strip, slider, sidebar and gestures, as a page of its own. Its words are handed to it | The player |
| The export, `diagram/webPage/` | Records the open diagram and writes the file | The reader, the engine and the solver |

- **The file** is the page and the player in one script, with the model.
- **The tab's preview** is the exported page itself, in a frame of the export window, so an
  author sees what readers get. The desktop app's security rules forbid scripts written
  into a page, so in the preview the page's script comes from a `blob:` address that the
  app makes once. Nothing else is different. It works under those rules in Chromium and
  WebKit.
- **A view for folding along inside Ori Studio**, if it is wanted, is the player with the
  app's own controls, shortcuts and translations.

How the page's code gets into a file: a plugin of the app's build
(`apps/web/vite/diagramPage.ts`) bundles the page on its own, with its CSS modules, and
gives the app the two as text, `virtual:diagram-page`. It is a chunk of its own, fetched
when the tab opens. The same plugin serves the dev server and the unit tests, so there is
nothing to build first and nothing generated to go stale.

What was shared instead of copied: Affine's formula, how a mark goes with its layer, and
the crease pattern's colors and widths. Each is one function or value that both use.

**A folder, not a package.** The drawing code would have to move into the package with it,
and 743 other files and 725 tests import something from those 76 files, while twenty
open pull requests change the drawing's folders. A fence gives the same guarantee without the
move: an ESLint rule like the one `src/paper3d/` has, and a check of the built page. The
folder can become a package later if something outside this repository needs it.

### Keeping both from breaking

| What could go wrong | What catches it | When |
| --- | --- | --- |
| The app's drawing changes, and the page breaks with it | There is one copy, so the tests of the video, the paper and the simulator are the page's too | CI, today |
| The recorded model and the player disagree | One type for both, so that changing one alone does not compile | CI, typecheck |
| The page's layers, marks or bright folds drift from the app's | Unit tests: layers equal the app's in all three kinds from both sides, a mark goes with its layer, and what is bright is what moves | CI, `web-tests` |
| The page picks up React, the store or the engine | The fence, and a test that bundles the page: none of these in it, and no larger than a set size | CI, lint and `web-tests` |
| A step throws, never arrives, or leaves something behind in the next | The built app exports the example crane, and two browsers fold it from the file: every step forward, back and in jumps (`scripts/diagram-web-page-check.mjs`) | CI, `web-client` |
| Everything runs, and looks different | `npm run diagram-corpus -- --web-pages` exports every diagram of the private corpus with the base and with the branch, draws each step before it, after it and with its layers apart, and lists the pictures that changed | By hand, before the PR |
| A new version breaks a file someone already has | It cannot: each file has its own player | |

- The walk is a step in the job that already installs both browsers, not a job of its own.
  It takes about 25 s on a Mac. Of seven faults put into the page to try it, it finds all
  seven.
- Browser checks wait until nothing moves, never for a fixed time. The prototype's checks
  used fixed waits, and ten of them failed when the machine was busy. All that the page
  waits for is animation frames and pictures, so a script that hands out the frames knows
  when it is at rest.
- Little of the app itself changes: which folds the reader lights, the states it gives
  out, Affine's formula taken out of its scene, and the pattern's style exported. The rest
  is new files.
- CI does not see a change of looks, only the corpus does. And WebKit on CI is not an
  iPhone.

Found while making the prototype, and to keep:

- The colored side of the paper may be its front or its back.
- A step may open on a picture of its own and still cut. Its first picture has layers
  too. The page must also work where a picture has none recorded.
- A crease under a fold line is left out, or the dashes fill in.
- When the view is turned, a mark is lifted and tilted with its layer, or it drifts off
  its crease.
- Nothing may be `position: fixed`: Safari colors its bars from it.

Found while it was reviewed, and to keep:

- Safari 17 says that an SVG is ready to be drawn before the photos in it are. The player
  waits for them, by the rule the app has for that.
- The paper for marks is another one for every way the layers can lie. Whatever the last
  picture did not use is let go of, or dragging the layers fills the graphics memory.
- A step that cannot be drawn shows its card's picture, and is left out of a fade instead
  of spoiling the step beside it.

### The tab

A live preview of the page at the left, with a switch between computer and phone. At the
right: Steps, Paper style, and Crease pattern (whether readers get it). At the bottom:
the file's name and size, and Export.

"Made with Ori Studio" is on the cover, small. Whether an author can take it off is open.

### Worth knowing

- **Leaving out the crease pattern hides it, and does not protect it.** A model that can
  be turned and unfolded holds its creases. An author who sells a crease pattern should
  be told so in the tab, in one line.
- The page is in the language the author exports in.
- Fold's window can get the same tab later: it has the motion, and no drawn pictures.

### What was measured

- The page's layers match the app's to within 0.0000001 of the sheet, in all three
  kinds, from both sides, on all five diagrams above.
- The paper it draws matches the author's picture on all 22 crane steps that can be
  compared.
- Every step of all five diagrams, forward, back and in jumps, runs without an error in
  Chromium and WebKit. The crane also does in Firefox 162, and in Chromium without a
  graphics card.
- 268 random runs of 50 or 60 actions each, on more than twenty diagrams, all come to rest
  as they should, and leave no picture in memory once closed.
- On all five diagrams, everything that is bright in the crease pattern is a fold that the
  paper makes in that step, and every fold made is bright. The ten steps that say to crease
  only part of a fold have that part bright. Before the change, 0.5% to 7% of the folds
  made were bright on the four that are drawn from crease patterns.
- The video draws the model as it did. Exported without the crease pattern before and
  after this change, two diagrams are the same in each of 5,804 frames, and the crane
  differs no more than two exports of one build do.
- Turning the largest model holds the display's full rate with the processor slowed six
  times; that model then takes 2.7 s to open. The graphics chip was not slowed.
- On the iPhone simulator, in Safari: the cover, steps, links, the drawer, its slider
  and kinds, turning, zooming with two fingers, Play and Reset view work by touch.
- One case of 50 fails: a fold line along a crease whose two halves are spread out of
  line cannot follow both. Accepted.

The tab was tried in the Mac app too. Its save window was the one thing not pressed by
hand there.

Not tried: a real iPhone, any Android phone, a screen reader, and the Windows app.

## Affected Areas

- `apps/web/src/diagram/player/` (new): the player, and the type of what is recorded.
- `apps/web/src/diagram/webPage/` (new): reading, recording, the format and writing the
  file. The page is in `page/`.
- `apps/web/vite/diagramPage.ts` (new): bundles the page into the app, as text.
- `apps/web/eslint.config.js`: the fence round the player and the page.
- `apps/web/src/components/diagram/DiagramExportModal.tsx`: the tab, whose parts are in
  `components/diagram/webPage/` (new). It is loaded with Fold's code, as the Video tab is
  (`DiagramFoldPage.tsx`).
- `apps/web/src/diagram/video/`, `apps/web/src/fold/video/`: reused. The reader decides
  which folds are bright, for the video as well, and gives out the states it folds
  between, for the layers.
- `apps/web/src/cp-workspace/folded/foldedLayerSpread.ts`, `layerSpreadSettings.ts`,
  `packages/layer-spread`: the kinds, their ranges and defaults come from here, so that
  the page and the app cannot drift apart.
- `apps/web/src/analytics/events.ts`, `docs/analytics.md`: exported, dismissed and failed,
  as the video has, with bucketed counts. The page itself reports nothing.
- `apps/web/vite.config.ts`: the page's code is not fetched ahead of use.
- `scripts/diagram-web-page-check.mjs` (new), `.github/workflows/ci.yml`: the walk.
- `scripts/diagram-dataset/webPages.mjs` (new): the page's pictures in the corpus run.
- Translations: the tab's words and the page's.

## Checklist

- [x] Work out what the page can show, and measure it on real diagrams
- [x] Prototype for computer and phone
- [x] Layers the reader can adjust, in a sidebar and a drawer
- [x] Find out what an iPhone does with the file
- [x] A step's folds are bright while they move (prototype)
- [x] Work out how the file and Ori Studio share one player, and what guards both
- [x] Agree the design
- [x] The reader lights the folds a step makes, in the video too
- [x] The player in its folder, fenced, with Affine's formula, marks and the pattern's style
      shared with the app instead of copied
- [x] Record the layers and marks at export, with tests against the app's own spreads
- [x] The format, with a number, and the file's writer: every word from the author escaped
- [x] The page as its own build: strip, slider, words, sidebar and drawer
- [x] The walk and the built page's check in CI, and the page's pictures in the corpus run
- [x] The plain pictures for where no script runs
- [x] The tab: preview, options, size, Export, on the web and in the desktop app
- [x] Analytics and translations
- [x] Check with the diagram corpus, Firefox, the keyboard, and with reduced motion
- [ ] Check on a real iPhone and an Android phone, which need the page at an address, and
      with a screen reader
- [ ] Later: a link from Ori Studio
- [ ] Later: the same tab in Fold
