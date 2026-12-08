# Swivel: the valley on the layer behind

## Goal

Swivel's "Valley and mountain" reads both lines the folder names as creases
of the layer facing the viewer at their meeting point V (`c` and `b`), and
computes the crease on the layer behind, `s = b − c`
(`swivel-valley-mountain.md`). A diagram can instead name the front layer's
hinge and the crease behind. It draws that valley dashed where it shows past
the front layer's edge and dotted where the front layer hides it, and leaves
out the front layer's other crease, which forms by itself. Picked as drawn,
the valley is read as the front layer's, a different swivel lands, and
nothing says so.

Found on an owner model (a quokka, Fold step 35, against steps 31→32 of its
diagram; the file is never committed). The valley runs from the kite top T to
V, the mountain from P to V, Inside. Read on the front layer, the valley
creases only from V up to where that layer ends, and the vertical through V
creases behind. Read as the crease behind, the front layer creases along that
vertical, and the diagram's result lands exactly. Picking the back flap's
piece of the valley as an existing crease changed nothing: every pick is
reduced to a model line before the engine sees it (`located_line` in
`ops_squash_family.rs`), and a line belongs to every layer under it.

For an inside swivel the ambiguity is built in. `c` and `s` are both valleys
as seen, and `s = b − c` is `c = b − s`, so the same two lines always admit
the other reading: the same three crease lines, with the named valley and
the computed crease on swapped layers. For an open swivel the valley is
either the front layer's hinge or the crease behind (a different third
line).

Decided (Zach, 2026-12-07): "just enumerate both possibilities and default to
the one that we think is closer to what the user wanted. So for example in
this case, because the two endpoints of the line i drew were on the two
endpoints of the back layer, that is probably the right solution, not the
front layer." He then said to write the proposal up ("Yes, write it"): judge
by the layer the valley's picks are on, front when they do not say, saved
steps naming their reading, open swivels the same. What was built follows;
where it differs from the proposal, it says so.

## Approach

**Engine** (`compound::swivel_valley_mountain`):

- `SwivelValleyMountain.valley_on: SwivelValleyOn`, `Front` (the default,
  serde-defaulted, so every saved op reads `Front`) or `Behind`.
- `build()` assigns the fan's rays by it:
  - inside: the mountain is the hinge `b` either way; behind, the named
    valley is `s` and the front layer creases `c = b − s`. The same three
    lines as the front reading, the valley and the computed crease on
    swapped layers; one fold where `c = s`;
  - open: the mountain is `c` either way; behind, the front layer's hinge is
    `b = c + s`, a third line of its own.

  Everything after `build()` reads the fan (the compile, nested plies, the
  crease behind split where it is hidden, regions, picture, other end), so it
  is unchanged.
- `State::swivel_valley_readings(op, picks) -> SwivelValleyReadings { two,
  picked }`. `two` is false where the readings make the same creases, where
  the lines turn a flap about the end of its hinges, and where neither names
  a swivel on a folded edge. `picked`: a picked point on the valley's line,
  away from V, on paper only one reading creases the valley on (that
  reading's layer's flat region, or a ply nested in the fold on that side)
  names that reading; no such point, or points that disagree, name nothing.

**Bridge** (`oristudio-fold-wasm`, `ops_squash_family.rs`):

- `valleyOn: 'behind'` on the op and on `otherEnd`; absent for the layer in
  front.
- `valleyPicks`, the tools' addition (never stored; registered in `keys.rs`
  beside `side`, `placement` and `closure`): the sheet points the asked
  valley was clicked through. Without it, the points its line was picked by:
  a crease pick's point, a free line's two points, an axiom's points and the
  ends of its edges.
- Where the asked valley reads two ways, the vertex answer adds `valleys`
  (in front, then behind: whether each lands, for the kind answered),
  `valley_on` (the reading the answer is for) and `valley_picked`. An op
  refused before it could be analysed is answered for the other reading when
  that one can be, which the step must then store. With `otherEnd` the asked
  valley is the second swivel's, unless the two share it.
- Differs from the proposal: no `'auto'` in requests. The tool always asks
  with a reading, in front until one is chosen, and decides from the answer.

**Tool** (`apps/web/src/fold`):

- `compound.swivelValleyOn`: the folder's choice, null for the reading the
  picks name. A new locate starts it again; a change resets the order.
- The reading folded (`swivelValleyOnToFold`): the folder's while it lands;
  else the one the picks lie on, while it lands; else the one that lands, in
  front first; else the one the engine answered for.
- A free line is stored by its ends on the paper, not where it was clicked,
  so the clicks travel beside it: `Located.picked`, `FoldTakenLine.picked`,
  `swivelValleyPicks`, then `withValleyPicks` on the first ask only. An other
  end that shares the mountain asks with its own clicks.
- Window: "Valley on" (Front / Behind) beside Kind, only where
  the valley reads two ways and both land, or where the picks name one that
  does not: that one is shown disabled, with its reason. Like Kind, the row
  appears once the swivel is previewed. Read behind, the note under the lines says the
  dotted crease is the valley and the crease on the layer you see follows.
- Step inspector: "Valley on: Behind", only for a step read behind.
- Other end: `FoldSwivelOtherEndTaken.valleyOn` comes from the first
  swivel's answer; the second swivel's valley reads as the first's where the
  two share it.
- Repeat carries `valleyOn` (the other end's too). Across a turn over it
  still refuses (`repeat_swivel_behind`).
- Preview, the step's picture and the Diagram draw nothing new. Behind, the
  folder's valley is the crease dotted where the front layer hides it, as
  the diagram draws it, and the front layer's computed crease is drawn too.

**File**: `valleyOn: 'behind'` on the op and on `otherEnd`, written only
when behind. Any other value locks the step. A build before this one reads
an unknown key and locks the step too, as for `otherEnd`, so the format
version stays.

**Analytics**: on `fold step added` for a valley-and-mountain swivel,
`swivel_valley` (`front`/`behind`) and, where the valley read two ways,
`swivel_valley_from` (`picks`/`fallback`/`only`/`switched`): whether the
default is the one folders keep. `fold choice offered` gains `swivel_valley`,
once per swivel asked whose valley lands read on both layers.

## Affected Areas

- `crates/oristudio-fold`: `compound/swivel_valley_mountain.rs` (the field,
  `build`, the readings, module docs), `compound/swivel_pair.rs`, `lib.rs`;
  `tests/swivel_valley_mountain.rs`, `tests/swivel_pair.rs` and two other
  swivel suites for the new field.
- `crates/oristudio-fold-wasm`: `src/ops_squash_family.rs` (the op,
  `valleyPicks`, the answer), `src/keys.rs`, `src/wire.rs`,
  `src/spatial/compound_choices.rs`, `src/spatial/compound_orders.rs`;
  `tests/vertex.rs`, `tests/spatial_compounds.rs`.
- `apps/web/src/fold`: `document/foldSequenceDocument.ts`,
  `document/foldSequenceFile.ts`, `engine/foldEngineWire.ts`,
  `engine/foldEngineSquashWire.ts`, `engine/foldEngineCompoundWire.ts`,
  `tools/foldToolState.ts`, `tools/foldStepBuilder.ts`,
  `tools/vertex/vertexStep.ts`, `tools/vertex/vertexToolWindow.ts`,
  `canvas/useFoldToolPreview.ts`, `canvas/useFoldCanvasVerbs.ts`,
  `canvas/foldCanvasModel.ts`, `canvas/vertex/swivelOtherEnd.ts`,
  `canvas/vertex/useFoldVertexStep.ts`, `repeat/repeatOperation.ts`, the
  step words (`stepSentence.ts`, `stepSentenceVertex.ts`,
  `sequence/foldSentenceStep.ts`); `components/fold/vertex/
  FoldVertexControls.tsx`; tests beside each, and
  `document/foldSwivelValleyBehind.wasm.test.ts`.
- `apps/web/src/analytics` (`events.ts`, `trackFold.ts`), `docs/analytics.md`;
  the `panels` and `tools` catalogs, English and the 8 translations.
- `implementation-plans/swivel-valley-mountain.md`: its premise points here.

## Checklist

- [x] Engine: `valley_on`, `build()` by reading (inside and open), one fold
      when `c = s`; module docs.
- [x] Engine: the reading the picks name (`swivel_valley_readings`).
- [x] Engine tests on synthetic models (never the owner's file): read
      behind, the layer behind creases along the valley; the picks name the
      reading; an inside valley halving the turn reads one way; open, the
      hinge is the sum; a saved op without the field reads in front; a flap
      turned about the end of its hinges reads one way; a pair, behind.
- [x] Bridge: `valleyOn` on the op and the other end; `valleyPicks`;
      `valleys`, `valley_on` and `valley_picked`; tests.
- [x] Every saved Fold sequence on this machine replays unchanged, this
      branch merged with main against main (`b4e6cbd`): 0 of 16,417 steps
      differ, over 703 files (the external corpus, the diagram corpus, the
      owner's test files, worktree artifacts and fixtures, Downloads) and 710
      sequences; the same outcomes on both sides (14,872 ok, 193 changed, 634
      broken, 8 locked), 193 swivel steps among them. The files hold 184
      swivels by their valley and mountain (21 made with their other end), in
      87 files. Against the branch's first base (`c60ce1c`) as well.
- [x] File: the key, round trip, a lock on other values; test.
- [x] Tool: state, requests, commit, the Valley on control, the note;
      window, step and builder tests; a wasm tool-flow test where the
      valley's clicks, not its stored ends, name the layer behind.
- [x] Other end and Repeat carry the reading; tests.
- [x] Words in English and the 8 translations; analytics properties and
      docs.
- [x] Browser: the quokka's step 35, drawn as in the report, starts on
      Behind and lands the diagram's next picture (state `fs1:e145a060…`,
      the Axiom 4 construction's); read in front it lands the old result
      (`fs1:107d875a…`). Before and after beside the diagram, from the app.
- [x] Browser, after the merge: the row shows once Inside is chosen, and
      Front switches the reading, the instructions and the note. Its first
      labels, "Front layer" / "Layer behind", were cut off (138 px of text
      in 117); "Front" / "Behind" fit in every locale, measured in the
      window's font.
- [ ] Zach reviews the Valley on control's copy from a screenshot.
- [x] Amend `swivel-valley-mountain.md`'s premise.

## Validation

- `cargo fmt --check`; `cargo clippy -p oristudio-fold -p oristudio-fold-wasm
  --all-targets -- -D warnings`; `cargo test -p oristudio-fold -p
  oristudio-fold-wasm`.
- `npm --workspace @treemaker/web run build:oristudio-fold-wasm` before
  anything in the browser.
- Vitest over `src/fold`, `src/analytics`, `src/components/fold`;
  `tsc --noEmit`; ESLint; `i18n:check`.
- The replay harness (scratch, not committed): every local `.osf` with a
  Fold sequence, de-duplicated by content, replayed through the app's own
  replayer on main's source and wasm and on this branch's, compared step by
  step (status, refusal, state fingerprint).
