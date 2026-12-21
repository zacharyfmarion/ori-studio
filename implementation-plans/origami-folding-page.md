# Origami folding software page

## Goal

Help a folder searching for software that folds origami on screen see what the Fold workspace does, in the workspace's own pictures and words, and open it to make a first fold.

## Approach

Use `/origami-folding/` for the public page, beside `/origami-diagrams/`. The existing `/fold` route opens the workspace. The page goes through the localized site registry like its siblings, so it gets its own search title and description, a footer link after the diagrams page's, the prerender and `site page viewed`. The landing's Fold section links to it from the end of its lead, as its Diagram section links to the diagrams page, and the site header's call to action opens Fold from it.

What the page says, in the order a reader needs it:

1. **The idea, shown.** The hero folds a traditional swan: every step of a real sequence, the folded paper beside its crease pattern, with the instruction each step carries. The crease pattern is in the app's own fold inks, mountain red and valley blue, with the creases its step made dashed. The page opens on the flat sheet, in the prerendered copy as in the browser, and the steps play from there until the reader picks one; Play and Pause are answered on the paper at once. A reader who asked for less motion gets the folded swan, still, until they press Play.
2. **How a fold is made.** Locate the line, pick the layers, see it before it lands: one whole-window capture of a valley fold being made as the next step of its sequence, and the three things in it.
3. **Every fold is a tool.** Eight of them, each pictured as the Diagram workspace draws its step (its fold lines and arrows, as a step sent to Diagram arrives) beside the paper it leaves, each named and described in the words its tool uses in the workspace. Collapse comes last, for the fold none of the others makes: creases drawn one by one on the sheet, folded in a single step. On a phone the eight are a swipe carousel, the landing's own (`LandingSwipeCarousel`), one fold on show at a time; everywhere else they are a grid of cards.
4. **It folds like paper.** A fold stopped part way in 3D, paper that cannot pass through paper, layers that keep their order.
5. **Work on the whole sequence.** Repeat, Unfold to step and Import crease pattern as pictures, the imported crease pattern in the fold inks as the hero draws one; inserting a step part way, seeing what a change did (the Changed and Broken marks on the strip) and choosing a layer order as points. A step folded part way goes in there and the later steps are folded again; the workspace starts no branches, so the page shows none.
6. **From a sequence to a diagram.** A model that was published, shown with its designer's leave, as one block: whose it is and where they offer it, then a row read left to right, the Fold workspace on the last step of the Christmas Tree Card's sequence and the first page of the diagram its designer made of it, each over what it is and which workspace made it. The page lies on a mat as the diagrams page lays its examples out, and its fact is the way on to that page. Under the block, the ways out (Send the steps to Diagram, the two exports, Send to Edit).

Every claim was checked against the workspace's code and catalogs before it was written, and each locale reuses the app's own strings wherever the English is the same sentence.

No picture is drawn by hand. `scripts/capture-fold-page-figures.mjs` drives a running dev server, replays a sequence in the real engine and asks the app's painter for each step, so retaking the page is one command. A fold's picture is made the way Send to Diagram makes a step: the paper before the fold with the step's own lines and arrows on it, at the pen weights a page prints them in. The swan, the named folds and the two window captures replay fixtures in the repo, and the Collapse is folded there on a fresh sheet. Because the pictures are the app's own, a picture that reads wrong is fixed in the app: a crimp drew one of its two lines until `foldStepMarkPlan.ts` gave a crimp step both, for every crimp sent to Diagram. The box behind the Repeat picture and the fan are models whose files are not in the repo: the script takes the folder that holds them as `--models`, and only their pictures are kept.

The Christmas Tree Card's two pictures are made the same way from its designer's file: the window is the workspace on the last step of the sequence, wearing the paper its diagram is drawn in, and the page is the first page of the app's own PDF export, which matches the published diagram's first page pixel for pixel. The designer's leave was for pictures. So the file stays out of the repo like the others, the page says what its designer said of it (the sequence was folded in the Fold workspace, and the diagram finished in the Diagram workspace), and its steps are not played as the swan's are. The link to where the designer offers the diagram is counted as `designer link opened`.

The diagrams page and this one are the same kind of page, so the frame they share is one component, `ProductPage` (hero with the two ways in, plate, section, points, split, showcase, closing), in a module of its own. The diagrams page was rebuilt on it with no change on screen. The frame then gained two rules of type that both pages wear: running text does not end on a line of one word, which re-wraps two sentences of the diagrams page, and a heading breaks between phrases in Japanese and between words in Korean.

## Affected Areas

- Web site pages, the landing's Fold section, the site header, localization, and analytics (the page view, the designer's link, and the fold on show in the phone carousel)
- The Diagram workspace's marks for a Fold step: a crimp's two lines (`apps/web/src/diagram/fold/foldStepMarkPlan.ts`)
- Public pictures: `public/fold-page/` and three captures in `public/landing/`
- Site registry, prerender and figure tests
- `scripts/capture-fold-page-figures.mjs`

## Checklist

- [x] Read the workspace's tools, catalogs and existing site copy; decide the sections and what each shows.
- [x] Write the capture script and take the pictures: the hero's two strips, the before-and-after pairs, the two window captures in both themes.
- [x] Move the diagrams page's frame into `ProductPage` and rebuild that page on it, pixel for pixel.
- [x] Build the page and the sequence player; wire the registry, header, landing link and analytics.
- [x] Translate the copy into the eight locales, reusing each locale's app strings.
- [x] Tests: the figures against their files, the player, the prerendered page.
- [x] Review the page at desktop, tablet and phone sizes in both themes and in every locale, the player and the links in a real browser, and the diagrams page against captures of its old code.
- [x] Show a published model in the diagram section: capture the Christmas Tree Card's window and the first page of its diagram, credit its designer and link to where they offer it, translate, test, and review it in the browser.
- [x] Review round: the hero's crease pattern in the app's fold inks; inserting a step in place of branches, in the copy and in the two window captures, which are retaken on the last step of their file; folding after diagrams in the registry.
- [x] Review round: the hero folds the swan; the folds section is "Every fold is a tool", each fold pictured as its diagram step beside its result, with a new swivel and Collapse in place of Tuck; the published model as one aligned block, and no stray link after it. Every picture retaken on current `main`, where a squash's push arrow is the fishtail and a reverse fold carries none.
- [x] Review round: the hero starts from the flat sheet and Play acts at once; a crimp step draws both of its lines (the Diagram mark plan, with its test), and its picture is retaken; the imported crease pattern is drawn in the fold inks; the folds are a swipe carousel on a phone.
