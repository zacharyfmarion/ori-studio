# Origami diagram software page

## Goal

Help a folder searching for origami diagram software see what Ori Studio can produce, read a finished diagram, and open the Diagram workspace to make their own.

## Approach

Use `/origami-diagrams/` for the public page. The existing `/diagram` route opens the workspace. Give the page its own search title, description, heading and crawlable PDF links through the existing localized site registry. Link it from the landing page's Diagram section and the site footer.

Lead with artwork from the crane export. Offer the boat, box and crane as printable examples with verified step and page counts. Follow the gallery with five illustrated editor features. Keep each feature visible in its own section, in reading order, with local controls to compare views or scrub a simulation. Credit Brandon Wong beside the penguin, as on the welcome screen. Show how to select or send a Fold sequence, mark a corner, illustrate an intermediate fold and choose an angle for a 3D step. Link the editor’s video walkthrough inline and identify its earlier interface. Review the new English copy before translating it. Keep the layout and copy in a site component so both the live route and the prerender pick up revisions.

A content and polish pass followed the first review, and a second followed the owner's notes on it:

- The hero opens with the words of the page's `<title>`, and its two loose notes are one short list. Each section opens with a heading and a sentence, and the headings step down from section to feature.
- Every feature with more than one view is the landing page's own slideshow (`LandingSwipeCarousel`, which now takes a slide whose picture is not a themed screenshot). The page's own arrows-and-counter control and its row of choice buttons are gone.
- The import feature became "Fold the model on screen first": the Fold workspace on a bird base, then Diagram's picker over that sequence. Annotate shows six steps of the example crane, one kind of mark each.
- Those two features show the whole window, in both themes, at the page's full width. `scripts/capture-diagrams-page-figures.mjs` takes them from a running dev server, so they can be retaken when the chrome changes; the masters live with the landing's in `public/landing/` and get their widths from `gen-landing-images.sh`.
- The simulated fold holds still under its slider: every caption is laid in one cell, and the readout keeps the width of "100%".
- The page ends with the Pages view beside the four things it sets, four tiles for the formats, and a closing call to action. Every line was checked against the workspace.

A third round moved the tutorial into the page, as a poster that becomes the player. Every page of the site is cross-origin isolated for the wasm engine, and a browser refuses YouTube's player in a frame there unless the frame is `credentialless`, which Chromium has and Safari and Firefox do not; in those the poster is the link to YouTube it started as. The hero's two buttons say where each way in runs, "Open on web" and "Download", and the landing's Diagram section links here from the end of its lead.

All of the page's copy is translated.

## Affected Areas

- Web site pages, homepage, localization and page-view analytics
- Public PDF examples and lightweight previews
- Site registry and prerender tests

## Checklist

- [x] Inspect the talk, verify the selected PDFs, and resolve the workspace URL.
- [x] Build the page, publish the example assets and connect discovery links.
- [x] Translate the copy and verify crawlable routes, metadata and downloads.
- [x] Review the page at desktop and phone sizes and prepare the review link.
- [x] Record spread and camera gestures on the penguin, crane and pleated fan. Give each a slideshow caption and a still for readers who prefer reduced motion.
- [x] Simulate step 16 of the Kawasaki Rose project and let readers scrub from the open sheet to the pinwheel in five-percent increments.
- [x] Content and polish pass: hero notes, section leads, details section, closing call to action, type and controls.
- [x] Second pass: the landing slideshow for Pose, Fold, Annotate and 3D; whole-window captures and the script that takes them; a still simulated-fold slider; a visual pages-and-formats section.
- [x] Third pass: the tutorial embedded, the hero's two ways in, Pose at full width, the landing's link in its lead.
- [x] Translate the copy added in those passes.
