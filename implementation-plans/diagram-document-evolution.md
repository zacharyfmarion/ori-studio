# Diagram documents across app changes: saved layout holds

**Status: parts 1 and 3 built, 2026-10-12, on `claude/diagram-launch-completion-59e60c`.
Part 2 decided by Zach and built, 2026-10-13; its rule replaced by Zach on
2026-10-15 (a step's place, not its band) and built on the title-block branch.**

After launch people will have saved diagrams, and the app will keep changing.
Three things would have hurt saved documents (Zach, 2026-10-12: "yikes yeah
all those would burn us"). This plan records the policy he agreed and what
was built for it.

## Goal

The policy: **look tweaks apply to everyone; layout never moves without the
user's consent.**

- A change to the packer reaches only new pages and pages the user re-packs on
  purpose (Re-pack Page, Re-pack All Pages). A saved page holds as it was
  saved.
- A change to a default reaches only new diagrams. A saved diagram keeps every
  setting it was saved with.
- A change to a look — a pen's width, a label's size, a band's colour default —
  reaches every diagram. That is by design: it moves nothing.
- A setting is retired through an explicit list that says how a file that still
  carries it is read, never by leaving it to be carried as an unknown field.

## Approach

### 1. A page's signature is its structure, never its packer (built)

Every stored flow-page arrangement (`DiagramDocument.pageArrangements`, keyed
by the page's first step) carries a signature (`pages/pageSignature.ts`); the
page holds while its signature matches. The signature used to include the
packer's version (`PACKING_VERSION`), so bumping it re-packed every saved
flow page on open, silently — and hand-moved frames kept their offsets against
new homes (reproduced with `artifacts/layout-review/crane_final_oldpack.osf`,
`crane-final-version-probe.mjs`).

- `SIGNATURE_VERSION = 'pack-3'` — the signature's **format**, frozen at the
  literal in every signature saved so far, so every saved arrangement still
  matches: zero re-packs for existing files. It changes only if the
  signature's *inputs* change (what the structure covers, or how it is
  digested). **Rule:** a build that changes them must also accept the old
  format's signatures — a page saved under the old format whose structure is
  the same, as the old format read it, still holds. No second format exists
  yet. `pageSignature.test.ts` pins three digests so such a change cannot slip
  through unnoticed.
- `PACKER_VERSION` (`pages/flowArrangement.ts`; `pack-4` when this part was
  built, `pack-5` since 2026-10-13: a size pin packed at its pin; `pack-6` the
  same day: a caption 3 mm under its picture, so captioned boxes pack a
  millimetre taller, while held pages keep their boxes; `pack-7` since
  2026-10-15: a page's first band at its area's left edge, step 1 at the top
  left, and a first step whose picture prints past its box set in as far as
  that picture needs) — the packer's own
  version, stamped on each newly packed arrangement as `packer`
  (`DiagramPageArrangement.packer`): read leniently (any string kept as it
  came; anything else dropped alone, the page still held), written back,
  absent on arrangements saved before. It never decides whether a page holds
  (`holdsArrangement` never reads it). It exists so a later build can offer
  "Re-pack to get the improved packing" without forcing it; every arrangement
  without one that holds was packed by `pack-3`. It was stamped `pack-3` at
  first, then bumped to `pack-4` the same day for the enlarged-step change
  (c1bd3d0a2: a set Size is no longer cut to its room, in the reference cell a
  fresh pack uses too, so an enlarged step gets a bigger box), so pages packed
  before and after that change can be told apart. Bump it with every change to
  what a fresh pack produces.
- An arrangement must stay drawable as stored. A packer change that needs data
  an old arrangement lacks gives the old arrangement a legacy reading; it never
  re-packs it.

Found on the way and fixed (commit "Sign a flow page as the layout draws it"):
since turns before the first step and after the last stopped printing
(79f9419ba), the layout signed a diagram's first and last pages without them
while the store (`signedSteps` in `stepPlaces.ts`) still counted them. The
store then refused every arrangement the layout packed for those pages: they
were packed afresh on every open and never saved, so any packer change would
have moved them. The store now reads steps exactly as the layout lists them.
That change of inputs predates this rule and was not made old-format-tolerant:
a diagram saved before 79f9419ba with a turn at either end has those pages
re-packed once (they already were, on every open, since 79f9419ba).

Forward compatibility: a build from before this change reads a `packer`-stamped
arrangement as a newer build's — it re-packs that page for display and writes
the stored one back untouched. Only pre-launch builds are affected.

### 2. A hand-moved step keeps its offset across a re-pack while it keeps its place (decided and built)

**Zach's rule (2026-10-15), replacing his rule of 2026-10-13 below: "steps
that change their place remove their offset (but they keep all the internal
moves like where the text box / image / number are relative to their step
bounding box".** As confirmed with him:

- A step's **place** is its slot in the layout: its page, its band (row), and
  its place along that band — on a grid, its cell. A step standing in a bend
  is in another place than one in a band. *Its page*, in the flow, is the
  page that starts with the same step (or, where that step is gone, has the
  same number), **while its rows stack the same way up** (the review's
  default, 2026-10-15; see "Review fixes" below): a right page after the
  first stacks its rows from its foot, a left one from its head, so a page
  that falls on the other side of its spread has each band where another
  was.
- An edit that changes a step's place clears its whole-step offset (`frame`),
  so it sits at its new home: the title block's toggle, Steps on page N (the
  shift), a step put in, taken out or moved before it on its page, a re-pack
  that moves it to another band or along its band, a re-pagination that moves
  it to another page or turns its page to the other side of its spread (a
  page break put in or taken out before it, the first page's side). A page
  renumbered by two keeps its side, and its steps their places.
- Kept, always: everything inside its own box — the number's, picture's and
  caption's offsets, the caption's width (`textWidth`), the size pin
  (`scale`), and an enlarged step's Size (on the step, never touched).
- A step that keeps its place keeps its offset, even when its page re-packs
  and its home moves a little: a step put in after it, Re-pack Page that
  keeps the plan, a page setting.
- The existing "steps moved home" notice and one Undo cover it. Opening a
  saved file still moves nothing: a held page is drawn as stored, and no rule
  change re-packs one.

Why: on Zach's crane, turning the title block on shifts pages 2–4 by two
steps. Under the 10-13 rule nine hand-moved steps (7, 10, 11, 14, 17, 18,
21, 24, 27) stayed on their page and in their band, so they kept offsets
made for the old layout, which on the new page 2 landed on each other and on
their captions (11 overlaps there).

**Built (2026-10-15)** — one predicate changed; where it runs is as below.
`repackedFrames.ts`: `flowSlot` reads a step's place in an arrangement —
its band, whether it stands in a bend, and how many steps of the same band
(or bend) come before it **as the band reads**: an even band left to right,
an odd one right to left, as the packer lays a ribbon (`flowPacking.ts`,
`rightToLeft: band % 2 === 1`). It is read from the boxes, so it needs no
record of the order the steps had when the page was packed, and the file
format does not change: a reorder, a step put in before it or one before it
taken out moves it along, a step put in after it does not.
`keepsMovedFrame(stored, first, stepId, now)` now takes the page's new
arrangement and compares the two places; the layout passes the arrangement it
packed, `adoptPacking` the one it takes in, so both still agree step for step.
The edit's own rule (`settlePlaces`: off its page, home at once) and the grid's
cell rule (`sameCell`, Decision 1A — already a place rule) are unchanged.

Tests that failed before (`artifacts/hand-offsets/failing-before.txt`):
`repackedFrames.test.ts` — `flowSlot` reading an odd band from the right; the
predicate sending home one whose place along its band changed (a step put in
before it, one before it gone, a swap), an odd band read from the right;
through the real packer, a
stale arrangement opened and Re-pack Page each drawing two steps swapped along
a band at home before any adoption, the adoption clearing exactly those. The
store's `diagramPageArrangements.test.ts` — Re-pack Page sending home a step
still in its band but second along it now, with its parts, caption width and
size pin kept; the crane's shape with the block on (pages two to four home
with all inside their boxes, page one's steps in their place keeping theirs,
the notice counting 25, one Undo restoring the diagram exactly); a step put in
or taken out before others on its page; an edit on a page before with its own
count leaving later pages' offsets. Guards, which the 10-13 rule would have
passed too: opening a saved file (written, read, laid out: nothing packed,
every offset drawn, no adoption), a grid's block toggle (every step whose cell
moved home, all inside its box kept, one Undo), and `keepsMovedFrame` keeping
a step in the same place wherever its home is now — it failed against the base
only because the predicate's signature changed (the base read `now.band` from
what is now a whole arrangement), and those steps keep their bands, which the
10-13 rule kept too (review, 2026-10-15). Tests that pinned the 10-13 rule were rewritten to
this one (`pageArrangements.test.ts`, the store's Re-pack, notice and title
block cases).

On the crane (`artifacts/hand-offsets/`, dev server :5395, `capture.mjs`):
opened with the block off, the PDF is the same to the byte before and after
this change, nothing unsaved. With the block on, all 22 hand-moved steps go
home (notice 22; at the base 13 went and 9 stayed), page 2's overlaps between
steps go from 11 to 5, and one Undo gives back the opened diagram (PDF the
same to the byte, every frame back). The 5 left on page 2 are not offsets: no
frame is moved there. They are size pins (steps 10 and 13, pinned at the old
page's scale) drawn past boxes that a page packed at k 0.840 cannot make room
for — the pin fallback of 2026-10-13 — and they go with page 2's pins alone
(`residual-page-2.json`). Pins are kept by this rule, so that is for Zach.

**Review fixes (2026-10-15): a page on the other side of its spread is a new
place.** The review found that a flow page renumbered by one — a page break
put in or taken out on an earlier page, the title block's toggle where pages
start with page breaks — or every page after the first when the first page's
side changes kept every offset on it: its steps keep the step their page
starts with, and their band and place along it read the same, but the page
falls on the other side of its spread, where its bands stack from the other
end (`flowLane.ts`: a right page the lane comes into at its spine reads from
its foot up; `flowPacking.ts` stacks `tops` the other way). An offset's
`across` is always down the page (`pagePlacement.ts` flips only `along`), so
one made against the neighbours above now pushed the step into the band that
used to be below it. On the crane, a page break before step 5 kept 19
offsets on pages 3–4; step 17's, (0, +74.4) mm, put it past the paper's foot.
The grid's page rule (same number or same first step, Oct 7, "3a") holds there
because only a grid page's number and side change; a flow page's rows turn
over with its side.

The fix takes the recommended default: the page's rows stacking the other way
up is a change of place for every step on it. `stepPlaces.ts`: `CellSlots`
keeps each flow page's `up` (`flowPagePlan(...).up`, the one predicate the
packer and the lane use), and `staysOnFlowPage` returns false where it
differs before and after the edit, so the edit sends those frames home in its
own undo step, with the notice and one Undo; the layout and adoption then see
no offset there. A page renumbered by two keeps its side and its offsets (an
existing test, retitled). No file change. The four comments still stating the
10-13 rule, and `repackedFrames.ts`'s page identity paragraph, now say it.

Tests that failed before (the one new line removed,
`artifacts/hand-offsets-review/failing-before.txt`: 6 failed, each on which
frames went home): `stepPlaces.test.ts` — the first page's side sends home
every frame after the first page, both ways, and a grid's none; a page break
renumbering later pages by one sends them home, and taken out again the same.
`repackedFrames.test.ts`, through the real packer, 24 steps six a page with a
page break at each page start — the title block turned on, the first page's
side, a page break on page one: every step on the turned pages home at the
edit, all inside its box kept, the layout drawing them at home, each page's
band 0 now at its other end while every step's band and place along it read
the same (so the slot alone could not see it), s0 keeping its offset. The
store's `diagramPageArrangements.test.ts` — a page break on page one with
page breaks at every page start: ten frames home at the edit, the notice 10,
nothing more on adoption, one Undo restoring the diagram exactly.

On the crane (`artifacts/hand-offsets-review/`, :5395, `review.mjs before|after`,
before = this branch at 5fb79bc1c): opened, the title block on, on and Undo,
on and off, Steps on page 2 = 12 and a step put in before step 15 give PDFs
the same to the byte before and after the fix (none turns a page over), and
Undo gives back the opened crane to the byte. A page break before step 5: the
base kept 19 offsets on pages 3–4 (notice 3), page 3 had 6 overlaps and step
17 printed past the paper's foot; with the fix all 22 go home (notice 22),
nothing prints off the paper, and the page reads top down from its head
(`break-p1-page3-open-before-after.png`). First page's side: the base kept
all 22 (no notice) with the same page drawn the same wrong way; the fix sends
19 home, steps 5, 7 and 8 on page 1 keep theirs (notice 19). **Not fixed by
this:** the turned page still has 8 overlaps between steps, every one from
size pins — none with that page's pins taken away (`report.json`,
`attribution`) — the pinned pictures drawn past boxes the re-packed page
could not make room for, as on page 2 under the title block above. Whether a
pin the step's new place cannot hold should go too is Zach's (open).

Open, from the same review, each Zach's call:
- **A page re-packed into more rows.** A step keeps its band index and place
  along it while its page goes from 3 rows to 4 at a much smaller scale
  (Steps on page 2 = 12; a step put in before step 15), so it keeps an offset
  though its home moved ~70 mm. Counting the page's rows into the place ("row
  i of n") is cheap for a full page, but a stored arrangement holds only the
  page's own steps, never a short last page's stand-ins, so the rows it shows
  there grow as steps are added at the end: every append that opens a row
  would send the last page's offsets home. Not built until he says what a row
  is.
- **Q2 of the title block** (`diagram-title-block.md`): turned on and then off
  again leaves every offset cleared though every step is back in its place;
  Undo is the way back.
- **Size pins** cause nearly every overlap left after an edit, here and in
  every case the review measured.

*The rule of 2026-10-13, as first built (replaced above):*

**Zach's rule (2026-10-13): keep a moved step's frame offset across any
re-pack while the step stays on the same page and in the same band; send it
home — the frame offset cleared — only when its band or its page changes.**
Part offsets (number, picture, text), size pins (`scale`) and caption widths
(`textWidth`) are relative to the step's own frame and always stay. It holds
for every way a flow page is packed afresh: an edit of its structure, Re-pack
Page and Re-pack All Pages, and a page whose stored arrangement is stale or
missing when the file opens. Reset This Page stays the way to clear hand moves
on purpose. Grid pages keep their cell rule.

Before this, an edit of a page's structure and Re-pack Page sent every frame
on the page home in the edit (`settlePlaces`), and a page packed afresh on
open kept every offset against its new homes with no check at all.

**Definitions** (`pages/repackedFrames.ts`):

- **Same band**: the arrangement the step was last held in placed it in the
  band the new packing does (`DiagramArrangedStep.band`), and in a bend there
  or not as now (`bend`). A step moved into or out of a bend has its home in
  the page's edge column instead of its band, so that counts as a band change.
- **Same page**: the page whose arrangement — held, stale or let go — is
  stored under the step it starts with now. The store moves a stale
  arrangement with its page as each edit lands
  (`followPageArrangements`, which replaces `dropStalePageArrangements` in
  the store's `commit`): a page keeps the arrangement under its first step; a
  page that starts with another step now takes the arrangement of the page of
  its number before the edit, when no page starts with that page's old first
  step any more; any other arrangement goes. So, as for a grid page (which is
  the same page while it keeps its number or its first step): a step put in
  at the start of a page, or the page's first step deleted or moved away,
  leaves its other steps on the same page; a page break before a page
  renumbers it and it is still the same page; a step pushed onto the next
  page, or pulled back onto the one before, changes page. Where no
  arrangement ever placed a step, its page is the same page while it keeps
  its number or its first step, and the step keeps its offset: no band is
  known to have changed (Zach's default).
- **Where it was**: the arrangement the step was last held in. A page whose
  structure an edit changes keeps it, stale, until the page is packed and its
  packing adopted; Re-pack Page and Re-pack All Pages let a held arrangement
  go by re-signing it `LET_GO_SIGNATURE` (`"let-go"`, which matches no page)
  instead of dropping it; a file opened with a stale one brings its own. A
  file saved in between carries the stale or let-go arrangement (file
  contract updated in `diagram-workspace.md`); a reader packs that page
  afresh as for any stale one.

**Built** — the new bands are known only once the layout packs the page,
after the edit has committed, so the rule is applied in three places, each
against the document's own stored arrangements:

- **The edit** (`settlePlaces`, in `commit`): sends home, in its own undo
  step, only the frames of steps it took off their page
  (`staysOnFlowPage`), and a new step's. A flow step's `k` among its page's
  steps no longer matters.
- **The layout** (`layoutDiagramPages(…, arrangements, stored)`;
  `layoutDiagram` passes the document's arrangements as `stored` in every
  measuring pass): on a page it packs afresh — here, or in an earlier pass —
  a moved step whose band or page changed is drawn at home, its frame offset
  left out and the rest of its placement drawn, its cell's `placed.offsets`
  without it, exactly as the adopted diagram lays out. So a read-only diagram,
  an export, Print and step files are right without any adoption, and the
  adopted diagram takes the same pages (`PreparedDiagramPages.adoptedAs`).
- **Adoption** (`adoptPacking`, run by the store's
  `adoptDiagramPageArrangements`): clears exactly the frame offsets the
  layout drew at home (`framesSentHome`; a newer build's `placeNewer.frame`
  with them, as `settlePlaces` does) and replaces the stale arrangements. Not
  an edit: no undo entry, not dirty (`onlyPackedSince` holds: a file saved
  before it packs and draws the same when it opens). Undo of the edit that
  caused the re-pack restores the old frames and the old arrangement.
- **The notice**: `diagramPlacesSettled` gains `added` beside `count`. It
  counts only frames actually sent home: by the edit, then by the adoption,
  which adds to the edit's notice when it follows it (`count` the edit's
  total, one toast updated in place, its Undo the edit's), and which offers
  no Undo where there is no edit (a diagram opened with a stale arrangement,
  `entry: null`). `diagram placements reflowed` fires once each time with
  `added`, so an edit and the adoption after it are two events, each with its
  own frames (`docs/analytics.md`).

Tests: `repackedFrames.test.ts` (the predicate; a stale arrangement opened:
the layout draws the two band-changed steps of nine at home before any
adoption, the adoption clears exactly those two and the adopted diagram draws
cell for cell the same; Re-pack Page with the same split; never stored:
every offset kept), `pageArrangements.test.ts` (following: own key kept, a
step put in at a page's start, its first step deleted, a renumbered page;
Re-pack lets go; `adoptPacking`: band change, a step into a bend, after an
edit as the store lands it, a file whose pages changed outside the app, never
stored), `stepPlaces.test.ts` (the edit's rule on flow pages held and not:
a step put in at a page's start and one pushed onto the next page, one pulled
back, page settings, renumbering, turns, Re-pack), the store's
`diagramPageArrangements.test.ts` (Re-pack Page keeps the frames, adoption
sends home the two band-changed ones with no undo entry, Undo restores the
held diagram; an edit's and its adoption's frames as one notice; a stale
arrangement opened: one frame home, `entry: null`, not dirty),
`diagramPageCounts.test.ts`, `usePlacementReflowNotice.test.tsx`.
`savedPagesHold.test.ts` and both goldens are unchanged.

**Browser proof** (`artifacts/layout-review/repack-keeps-hand-moves-probe.mjs`
on :5320; screenshots, logs and `report.json` in
`artifacts/layout-review/out/repack-keeps-hand-moves/`: `baseline/` is the
build before this part, `after/` and `after-ef/` this one):

- `crane_final.osf` page 2 (steps 10–20, 9 frames moved: steps 11–19), Re-pack
  Page: k 0.93 → 0.98 and the same plan, so **every moved step keeps its band**
  (0, 0, 0 | 1, 1, 1 | 2, 2, 2) and all 9 offsets are kept, their homes
  moving by up to 12 mm (step 13's box x 152.67 → 140.67, step 18's 60.36 →
  49.18). Before, all 9 went home (count 9).
- Bands set to 4 on the same file (an edit that re-packs every page): on page
  2 four moved steps keep their bands and offsets (11, 12 in band 0, 14 in 1,
  17 in 2) and five go home (13: 0 → 1; 15, 16: 1 → 2; 18, 19: 2 → 3); the
  notice says 5; the diagram the edit left, laid out with nothing adopted,
  draws page 2 box for box as the adopted one; Undo brings back the page cell
  for cell, every frame with it.
- Page 2's first step deleted: the arrangement follows the page to its new
  first step (`step-0a37…`), the page is packed afresh, step 16 (was 17) goes
  from band 2 into the bend after band 1 and home (count 1); the other 8 keep
  their offsets; drawn the same before adoption.
- `crane_final_oldpack.osf` (every arrangement signed by an old format, so
  every page packed afresh on open): no step changes band on any page, so
  every offset is kept, as before this part.

**What it shows Zach (open).** On the crane the band rule keeps every offset
through Re-pack Page and through opening `crane_final_oldpack.osf`, because no
band changes there — the homes move inside their bands. The offsets were
fitted tightly against the old homes, so both leave the clashes the brief
reported for the old-format file: step 11's number on step 16's caption
(20.6 mm²), step 13's number on step 15's caption (18.5 mm²), step 12's
picture on step 13's caption (24.2 mm²) and steps 11 and 12's pictures
(8.7 mm²) — the same four on the re-packed page 2 and on the old file opened
(`after/A-page-2-repacked.png`, `after/D-oldpack-page-2.png`). Before this
part Re-pack Page sent all 9 home, which made two other clashes (step 10's
picture on step 16's caption, 81.9 mm²; step 12's number on step 15's
caption, 22.0 mm²) and lost every hand move. With the Bands-4 edit the kept
offsets sit against homes that moved across the page inside their bands
(step 14's box 145.5 → 31.5 mm from the left). Whether "same band" should
also ask the home to stay near where it was (or keep the frame where it was
on the page) is his call; nothing here decides it.

### 3. Every page setting is written; an unsaid one reads as its legacy value (built)

`writePageSetup` used to write `stepsPerPage`, `pathWidthMm`, `pathColor`,
`firstPageSide` and the five flow packing settings only when they differed from
their defaults, so changing a default would have silently changed every saved
diagram that never touched it — and, for the packing settings (part of the
signature), re-packed it.

- `writePageSetup` writes every page setting, always, in one order.
- `PAGE_SETTINGS` (`document/pageSettings.ts`) holds each setting's `default`
  (a new diagram's: `DEFAULT_PAGE_SETUP` is made from it) and `legacy` value
  (what a file that does not say it reads as: the value that draws the page as
  the build that wrote the file drew it). A future default change is a
  one-line change to `default` alone.
- `normalizePageSetup` falls back to the legacy value for a missing or damaged
  setting. Today every legacy value is what an unsaid setting already read as —
  the default, but for the layout (`grid`), the steps per page (the file's
  columns × rows), the title block (off, where a new diagram's is on; added
  2026-10-14, `diagram-title-block.md`) and the scale steadiness (0.85, where
  a new diagram's is 0.5 since 2026-10-15, `diagram-flow-packing.md`,
  "Scale steadiness 0.5 for a new diagram": the first default changed under this
  rule, one line in `PAGE_SETTINGS`) and where the step numbers go (`box`, each
  at its box's top-left corner, where a new diagram's are `ink`, by its
  drawing; added 2026-12-08, `step-number-placement.md`) — so no existing file
  opens differently.
- **Adding a setting:** give it a default and a legacy value in the table; its
  legacy value reproduces how pages were drawn before it existed and never
  changes once a build that knows it has shipped.
- **Retiring a setting:** put its key on `RETIRED_PAGE_KEYS` in
  `diagramFile.ts`, which reads it on purpose — migrated into what replaced it,
  or let go — and never writes it. It is never carried as a newer build's
  unknown field. `scale` (One scale / Fit each, retired 2026-10-06) is the
  first entry.
- The rule is in the file contract at the top of `diagramFile.ts`.

### Audit: other fields written only when not default

Classified by what a change to their default would do: (a) moves pagination,
packing or a signature — write explicitly, like the page settings; (b) look
only — leave, look tweaks apply to everyone; (c) absence is itself a value —
leave.

| Field | Where | Class |
| --- | --- | --- |
| Page: `stepsPerPage`, `pathWidthMm`, `pathColor`, `firstPageSide`, `flowBands`, `flowPreferBands`, `flowBendSteps`, `flowNesting`, `flowSteadiness`, `stepNumbers` (added 2026-12-08), `stepNumberDisplay` (added 2026-12-14) | `writePageSetup` | (a) — now always written (band width and colour are look, but are page settings and go with them) |
| Step `pageSteps` | `writeStep` | (c) no own count: the page fills with the default |
| Step `zoom` | `writeStep` | (c) not enlarged |
| Zoom `scale` | `writeStepZoom` | (c) Fill |
| Zoom `edge`, `frame`, `imprint`, `areaWas` and their `anchor`/`scale`/`edge`; outline `radius`/`size`/`angle` | `writeStepZoom` | (c) the shape's own edge, no frame set, no capture record; `edge` absent is also a look rule (b) |
| Step `place` and each offset, `scale` pin, `textWidth` | `writeStepPlace` | (c) where the layout puts it |
| Step `light` (added 2026-12-21, `diagram-step-light.md`), and a light's `strength` | `writeStep` (`writeStepLight`) | (c) an unsaid light is the diagram's, and an unsaid strength full, for good |
| Arrangement step `bend`, `zoomScale`, `numberRoom` (added 2026-12-08, `step-number-placement.md`); arrangement `packer` | `writePageArrangements` | (c) not in a bend; packed at Fill; the 5 mm over its picture every box kept for its number before; packed before packers were recorded |
| Annotation `width`, `tail`, `color`, `bold`, `halo`, `sizePt`, `offsetPt`, `radiusMm`, `edge`, a star's or eye's `scale` | `writeAnnotation` | (b) look: a pen, a size, a colour. A held page never moves for them; a mark that reaches further prints past its box until Re-pack |
| Annotation `anchor` | `writeAnnotation` | (b) "the default rule" picks where an enlarged step's frame lands: picture content, never a page's layout |
| Annotation `bend`/`path`/`back`, `fill`, `rotate`, `axis`, `other`, `ticks`, `kinks`, `hidden`, `mirrored`, `numbered`, `shortDividers`, `behind`, `angle`, an area's `scale`, `radius`/`size`, `parts`/`offset`/`depth` (always written for their kinds), `imported` | `writeAnnotation` | (c) absence has a fixed meaning: an exact arc, a white fill, one tick, one Z, to the right, in front, no turn, Fill, drawn by hand |
| Path node `in`, `out`, `type` | `writePathNode` | (c) a straight node |
| Crease-pattern render `side`, `flipCreases`; flat-fold `spread` | the source as read (`readCpRender`) | (c) the front, not flipped, no spread |
| Simulated render `foldedOrder` (added 2026-12-27, `simulated-folded-order.md`) | the source as read (`readCpRender`) | (c) off: an unsaid one's layers are drawn by depth, for good |
| Picture `styleKey`, step-diagram `mirrored` | the picture as read | (c) |
| `titleBlockContent` and its `model`, `pattern`, `subtitle`, `credits` and `note` (added 2026-10-14 and 2026-10-15, `diagram-title-block.md`) | `writeTitleBlockContent` | (c) an unsaid source means Auto, and an unsaid subtitle, credits or note none, for good; a new diagram writes its subtitle and credits at creation, and so does the block’s toggle, turned on, where the content says no subtitle and no credits (the author’s own act; 2026-10-15) — a part a newer build writes of a kind this build has no name for, a richer subtitle or note among them, is carried |
| The title block's `modelSize` and `patternSize` (added 2026-10-15, `diagram-title-block.md`, Phase 1c) | `writeTitleBlockContent` | (b) look: unsaid is the build's default (0.59 and 0.79), which may change for every file; the block's height is the page setting, so no step moves. Since 2026-10-15 a pair that would leave the model off the pattern's corner is drawn with the pattern as large as fits (`fittedArtSizes`), and a part set to none is laid out at its default size, its own kept for its return |
| What Auto finds for the title block: the last step with a picture, the last linked pattern | `resolveTitleBlock` (`pages/titleBlockContent.ts`) | (b) a look, as an annotation's `anchor` rule is: the content is in no signature, so no step moves when it changes. Unlike a pen or a gap, a change to it changes content on old files (which model or pattern their block pictures), so it is Zach's call |

Only (a) changed. A (c) field's absence is a value in its own right, so it is
never redefined: to give new marks another default, write the new value on new
marks, explicitly, and leave what absence means alone — it is that field's
legacy value.

## Affected Areas

- `apps/web/src/diagram/pages/pageSignature.ts` — `SIGNATURE_VERSION`, the
  format rule; `holdsArrangement` never reads the packer.
- `apps/web/src/diagram/pages/flowArrangement.ts` — `PACKER_VERSION`, stamped
  by `packedArrangement`.
- `apps/web/src/diagram/document/diagramDocument.ts` —
  `DiagramPageArrangement.packer`; page setup docs; `normalizePageSetup` reads
  legacy values; defaults re-exported from the table.
- `apps/web/src/diagram/document/pageArrangements.ts` — `packer` rounded,
  compared, read leniently, written back.
- `apps/web/src/diagram/document/pageSettings.ts` (new) — `PAGE_SETTINGS`,
  `DEFAULT_PAGE_SETUP`, `DEFAULT_FLOW_PACKING`, `legacyStepsPerPage`.
- `apps/web/src/diagram/document/diagramFile.ts` — file contract; every page
  setting written; `RETIRED_PAGE_KEYS`.
- `apps/web/src/diagram/pages/stepPlaces.ts` — `signedSteps` reads steps as
  the layout lists them. Part 2: `staysOnFlowPage`, `framesSentHome`;
  `settlePlaces` sends a flow frame home only off its page; `sameCell` is the
  grid's alone.
- Part 2: `pages/repackedFrames.ts` (new: `keepsMovedFrame`, `placedIn`);
  `pages/pageArrangements.ts` (`followPageArrangements` replaces
  `dropStalePageArrangements`, `LET_GO_SIGNATURE`, `repackPages` lets go,
  `adoptPacking`); `pages/diagramPageLayout.ts` (`stored`, a frame drawn at
  home on a page packed afresh); `pages/diagramPages.ts`; the store's
  `commit` and `adoptDiagramPageArrangements`, `diagramPlacesSettled.added`;
  `pages/usePlacementReflowNotice.ts` (one toast per edit, no Undo without
  an edit); `docs/analytics.md`; the file contract in `diagram-workspace.md`.
- Tests: `pageSignature.test.ts` (frozen digests, packer never asked),
  `savedPagesHold.test.ts` with the frozen fixture
  `document/__fixtures__/diagram-held-pages.json` (a file saved before this
  change holds, writes back with its settings said, and keeps holding in a
  build whose packer version is bumped), `diagramFile.test.ts`,
  `diagramFileV1.test.ts`, `diagramDocument.test.ts`,
  `document/pageArrangements.test.ts`, `stepPlaces.test.ts`,
  `turnsBetweenSteps.test.ts`.
- Not edited here: `implementation-plans/diagram-flow-packing.md` still names
  `PACKING_VERSION`; read it as `SIGNATURE_VERSION` (format) and
  `PACKER_VERSION` (packer) as above.

## Checklist

- [x] Signature covers the page's structure only; `SIGNATURE_VERSION` frozen at `pack-3`, the format rule written down
- [x] `PACKER_VERSION` stamped on newly packed arrangements as `packer`, read leniently, written back, never asked
- [x] `PACKER_VERSION` bumped to `pack-4` for the enlarged-step packing change (c1bd3d0a2)
- [x] `PACKER_VERSION` bumped to `pack-7` for step 1 at the top left (`diagram-title-block.md`, 2026-10-15; missed by 3789b31b3, bumped in its review)
- [x] `PACKER_VERSION` bumped to `pack-8` for step numbers by the drawing, each box keeping its own room for its number (`step-number-placement.md`, 2026-12-08)
- [x] `PACKER_VERSION` bumped to `pack-9` for flow steps sized by their paper and enlarged steps sized by the steps around them (`diagram-step-sizing.md`, 2026-12-09)
- [x] Store and layout sign a diagram's first and last pages alike (turns at the ends)
- [x] Frozen fixture: a file saved before the change opens with every page held, nothing adopted, every step in its box
- [x] A bumped packer version holds every saved page and packs only a re-packed one, stamped with it
- [x] Part 2 (Zach, 2026-10-13): a moved frame keeps its offset across any re-pack while its step stays on its page and in its band — the edit, the layout and adoption each apply it; stale and let-go arrangements kept for their bands; one notice per edit
- [x] Part 2 browser proof in `artifacts/layout-review/out/repack-keeps-hand-moves/`
- [x] Part 2, for Zach: on the crane no band changes through Re-pack Page or the old-format open, so tight offsets clash against homes moved inside their bands — answered by his rule of 2026-10-15: a step that keeps its place keeps its offset, "even if its page re-packs and its home moves a little"
- [x] Part 2 revised (Zach, 2026-10-15): a moved frame keeps its offset while its step keeps its place — page, band, place along the band as it reads (`flowSlot`) — and goes home when any changes; everything inside its box kept; the edit, the layout and adoption as before; tests that failed before, crane evidence in `artifacts/hand-offsets/`
- [x] Part 2 review fixes: a flow page whose rows now stack from its other end (renumbered by one, the first page's side) is a new place for every step on it, sent home by the edit (`staysOnFlowPage`, `CellSlots.up`); stale comments; guards listed apart; crane evidence in `artifacts/hand-offsets-review/`
- [ ] Part 2, for Zach: a page re-packed into more rows ("row i of n"), Q2 (off again restores no offset), size pins that the new place cannot hold
- [x] Every page setting written; `PAGE_SETTINGS` with default and legacy values; `normalizePageSetup` reads legacy values
- [x] File contract: settings said, adding (legacy value) and retiring (`RETIRED_PAGE_KEYS`) a setting
- [x] Audit of the other fields written only when not default (table above); only page settings changed
- [x] `stepNumbers` added (2026-12-08, `step-number-placement.md`): legacy `box`, a new diagram's `ink`; every saved file writes `box` back
- [x] `stepNumberDisplay` added (2026-12-14, `step-number-display.md`): legacy and default `apart`; every saved file writes `apart` back, and a newer build's unknown value reads `apart` and is written back as it came
- [x] Browser proof in `artifacts/layout-review/out/document-evolution/`
