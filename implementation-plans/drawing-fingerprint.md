# Drawing fingerprint: cutting a line differently is not a change

## Goal

A Diagram step linked to an Edit sheet should go out of date when the sheet's
drawing changes, and not when its lines are only cut into different pieces.

Today a link keeps `rc1:` (`pattern-identity.md`), a fingerprint of the
sheet's line *pieces*. Edit cuts and rejoins lines all the time without the
drawing changing:

- Drawing a line splits every line it crosses where they cross (the kernel's
  `divide_line_segment_with_new_lines`, as Oriedita's). Deleting it again
  leaves the cuts.
- Delete Extra Vertices (the rail button, ⌘⇧V) joins pieces back together
  across the whole pattern at once.

Either one marks every step on the affected sheets out of date, and nothing in
their pictures has changed. Found on a designer's 152-step diagram, which is not
committed. There, 46 of the 59 steps linked to Edit sheets read out of date.
For 26 of them, the sheet at capture time survives as a Fold Import CP copy. In
every one of those, today's sheet is the same drawing cut differently. For 10
of them, running Delete Extra Vertices on the copy reproduces today's sheet
exactly.

## Approach

**A new rule, `rc2:` — the drawing.** It works like `rc1:` once the pieces are
joined. Two pieces join when all of these hold:

- they keep the same attributes `rc1:` keys (`active`, colour, custom colour,
  fold magnitude);
- they meet end to end at one point (their ends round to the same step);
- they lie on opposite sides of that point;
- the point lies within one rounding step of the segment between their far
  ends.

Joins chain: three pieces in a row become one run. A run's ends are its two
extreme endpoints along it, which are real endpoints of the lines rather than
anything computed. The frame, rounding and keying are `rc1:`'s, applied to the
runs. So a cut or a join anywhere leaves the fingerprint as it was, and
anything `rc1:` saw as a change of the drawing still is one: a line moved,
lengthened, recoloured, given another fold, added or deleted.

What this deliberately does not do:

- Join overlapping pieces that do not meet at an end. Cutting and joining
  never makes them.
- Change Edit's own folded-figure staleness (`cs1:`, `foldedFigureStaleness`).
  That is a different check with its own fingerprint.
- Make a folded capture independent of the cuts. On the designer's diagram,
  one folded step captured from its sheet as it was then and as it is now
  (the same drawing, cut differently) draws some lines black in one picture
  and grey in the other. Such a step now reads current, and Refresh would
  redraw those lines. That is the capture depending on how lines are cut, a
  separate fix.

**Every saved fingerprint is read by its own rule**, as `cs1:` already is:

- `rc2:` is compared with the drawing today.
- `rc1:` is compared with the pieces today, as before.
- Anything else is compared absolutely (`cs1:`).

That applies to:

- Diagram links: status, finding a moved sheet, Pose.
- Held spots.
- Fold's Import CP revision.

`StepCreases` keeps the `rc1:` pair beside the `cs1:` one, each taken only
when a link by that rule asks for it. A single function, `fingerprintLike`,
picks the value a saved fingerprint is compared with, so no caller compares
raw strings.

**Writers write `rc2:`:** capture, Refresh, Show as, Relink, a References
step, Fold's Import CP, a picked held spot, and one re-keyed after its sheet's
drawing changed. A pose of a step whose older fingerprint (`rc1:` or `cs1:`)
still matches keeps it, as it already did for `cs1:`: a turn is not a new
picture, and annotation carry compares the two fingerprints. A held spot
re-keyed at a fold or a save keeps an older fingerprint the same way, so
opening a project and saving it rewrites no spot.

**Nothing is migrated.** An `rc1:` link keeps its value until a capture
rewrites it. Until then it is compared by `rc1:`, so opening a file changes no
step's status, and cutting its sheet's lines still marks it out of date. A
current `rc1:` link could be upgraded safely at save. That is a follow-up, not
this change.

**Older builds.** A link saved with `rc2:` and opened in a build without it reads
out of date there: that build compares an unknown rule absolutely. If its sheet
has moved since, that build cannot find it and shows its pattern as missing, as
it would a `cs1:` link's. The picture is kept either way. A held spot
reads as a newer build's entry and folds from the middle. A Fold import reads as
changed. Refresh in that build writes `rc1:` again. This is the same trade
`rc1:` made over `cs1:`.

## Affected Areas

- `apps/web/src/cp-workspace/regions/regionIdentity.ts`: the `rc2:` rule, the
  joins, and the rule predicates.
- `apps/web/src/cp-workspace/regions/regionCreases.ts`: the `rc1:` pair on
  `StepCreases`, `fingerprintLike`, comparisons by rule.
- `apps/web/src/diagram/capture/poseController.ts`: a pose keeps an older rule
  that still matches.
- `apps/web/src/fold/collapse/projectCpRevision.ts` (`linkedCpRevision`, used by
  `useFoldCollapse.ts`): Import CP's "changed" check by the saved revision's
  rule.
- `apps/web/src/cp-workspace/held/heldFacesFile.ts` and `heldSpots.ts`: both
  relative rules read as this build's; a re-keyed spot keeps an older
  fingerprint that still matches.
- `implementation-plans/pattern-identity.md`: a pointer to this rule.

## Checklist

- [x] `rc2:` rule with joins, unit-tested (cuts, joins, crossings, gaps,
      attributes, translation, order)
- [x] Comparisons by rule: `fingerprintLike`, `creasesMatch`, moved-sheet search,
      Fold import, held spots file
- [x] Writers write `rc2:`; a pose keeps an older rule that still matches
- [x] Tests: link status after a cut and a join (new link current, `rc1:` link
      as before), held spot file, Fold import revision, pose keep rule
- [x] Validation: lint, typecheck, affected unit tests, diagram corpus, the
      designer's file before and after
- [x] Draft PR
