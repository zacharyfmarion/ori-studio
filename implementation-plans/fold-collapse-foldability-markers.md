# Fold Collapse: Edit's foldability markers and check

## Goal

While Collapse is in hand, mark every vertex where the creases set can't
fold flat. Use the shapes and colours of Edit's Check foldability (Oriedita's
legend): a triangle for an odd number of folds, a square for Maekawa, a
circle or ring for Kawasaki, and big-little-big wedges. Edit's own CAMV
check decides them, run on what the Collapse would fold. Collapse's
approximation no longer decides them.

Today Collapse:

- stops at the first bad vertex and draws a plain red dot there, on both panes;
- checks only Maekawa and Kawasaki, plus a crease ending alone;
- never checks big-little-big, or vertices on the paper's edge.

So a pattern with three problems shows one dot. A big-little-big problem
passes this check and is left to the layer-order search, which can say only
that no order fits.

## Approach

### What exists

**Edit's check and markers**

- Edit's `CheckCamv` (`crates/oristudio-cp/src/lib.rs`) runs
  `checks_spatial::dispatched_camv`. It turns the findings into
  `CommandDiagnostic` entries, the web's `OristudioCpDiagnosticEntry`,
  through the private `flat_foldability_diagnostics`.
- On a pattern whose creases are all classic (the border, and mountains and
  valleys at 180°), that dispatch is Oriedita's Check4 verbatim, which the
  Oriedita oracle gates. Its 3D closure check and interior-border check run
  only for an unassigned crease or one with a fold angle.
- `cp-workspace/diagnostics/geometry.ts` gives each entry a shape and tone
  (`cpDiagnosticMarkerStyle`) and builds the WebGL geometry
  (`buildCpDiagnosticMarkers`, `buildCpDiagnosticWedges`).
- `CreasePatternWebglCanvas` hands that geometry to the regl renderer's
  `setDiagnosticMarkers` / `setDiagnosticWedges`.
- Edit's list: the HUD (`CpDiagnosticHud`), the glyph (`CpDiagnosticGlyph`,
  titled with its legend name) and the sentences (`foldabilityMessages.ts`).

**Collapse's check**

- `check_vertices` in `crates/oristudio-fold/src/collapse.rs` is Ori Studio's
  own code: a crease ending alone, then Maekawa, then Kawasaki (1e-6 rad).
  - It looks at inside vertices only and refuses at the first failure
    (`collapse_not_flat_at_vertex { rule, point }`).
  - Flat creases take no part: a fold that ends on one ends alone.
- The web draws that point as `marked`, a red dot
  (`useFoldCreaseCollapseMarks`), and words it in
  `creaseCollapseToolWindow.ts`.

### Assessment: clean reuse, no new architecture

The pieces exist:

1. **The check.** It is a pure function over a kernel model, and the Fold
   wasm already links the CP kernel: `oristudio-fold`'s `kernel` feature,
   on for the browser build, carries Import CP and Send to Edit.
2. **The conversion.** Fold already converts to that model in one place,
   `crates/oristudio-fold/src/kernel.rs`. It has `KernelFrame` placement, the
   letter-to-colour table and the kernel's insertion path for a drawn line.
3. **The renderer.** Both Fold panes are `PaperPane`s, drawn by Edit's regl
   renderer, which already has the marker and wedge programs. `PaperPane`
   lacks only two props.
4. **The geometry.** Marker geometry has no scale built in: centres are in
   model space and sizes in screen pixels. It works in the panes' sheet units
   unchanged.

None of the seams is large:

- **Precreases are left out of the check's model.** This is the one place a
  straight reuse of Send to Edit's conversion would go wrong.
  - Send to Edit spells a precrease as an unassigned line remembering its
    letter. Edit treats that as undecided: it checks a vertex it touches with
    its 3D closure check instead, which marks it differently.
  - Check4 alone would mark every vertex where only precreases meet. No folds
    are there, so the check reports "fewer than two".
  - Collapse's precreases are decided: they stay flat. So this model holds
    the folds and the border only, as Collapse's own check reads them and as
    the pane draws a precrease (aux ink, eb961154c).
  - The model is then all classic, so Edit's check is Check4 verbatim.
- **The border goes in, and new folds divide what they cross.** Check4 finds
  vertices only at segment ends, and it knows an edge vertex by its two
  border lines.
  - So the border goes in as edge lines.
  - Each new fold goes in through the kernel's insertion path, as a line
    drawn in Edit does. That divides the lines it crosses or ends on.
- **The engine core stays free of the CP kernel by design** (the `kernel`
  feature). So the check runs at the kernel boundary, called from the wasm's
  `open_collapse`. Core's `check_vertices` stays for replay and for builds
  without the kernel.
  - Two vertex checks then exist. Core's and the import decide whether a
    Collapse opens; Edit's says where it can't fold, beside their refusal
    (D1, settled by Phase 0).
  - Removing the duplicate would make the engine depend on the kernel. That
    is the one real architecture change, and not worth it here.
- **Edit's HUD list reads Edit's store directly and takes no props**
  (`useCpDiagnosticList`). This plan doesn't reuse it (D5). Reusing it would
  mean splitting it into a store binding and a presentational list.

### Engine

- **`oristudio-cp`**: move the body of the `CheckCamv` arm into
  `pub fn check_camv_diagnostics(model)`. It returns the entries and whatever
  else the arm reports, and the arm calls it. Fold then calls exactly what
  Edit does. Edit's output doesn't change, and Check4 itself is untouched
  (porting discipline).
- **`oristudio-fold` core**: split the derive out of `Collapsing::holding`:
  `pub fn derive(parent, named) -> Result<CollapseDerived, CollapseRefusal>`.
  - It returns the refusals that come before the vertex check, then the
    derived pattern with the new creases kept apart.
  - There is no change in behaviour, and `holding` can take the derived
    pattern.
- **`oristudio-fold` `kernel`**: add
  `collapse_flat_findings(parent, &derived) -> Vec<CommandDiagnostic>`:
  - the derived pattern in `KernelFrame`: the border as edge lines, mountains
    and valleys classic, and nothing else (precreases and crease marks left
    out);
  - the parent's lines added as they are (already divided at its vertices),
    and each new fold inserted through `add_line_segment_like_worker`. So is
    each part of a crease mark the Collapse folds: a mark lies beside the
    face graph, so it crosses the parent's creases with no vertex there
    (found in the build);
  - then `check_camv_diagnostics`, with each point and big-little-big segment
    mapped back to the sheet by `KernelFrame::to_sheet`;
  - kept only at the vertices the Collapse touches (D2): a point on a piece
    of the parent's creases whose kind it changes, a crease mark it folds or
    a new fold (`CollapseDerived::touches`). Edit still checks the whole
    pattern, so each finding keeps the id Edit gives it.
- **`oristudio-fold-wasm` `open_collapse`**: after the derive, run the
  engine's own check and the import as before. If either refuses, Edit's
  findings are read and go with its refusal (D1): `IoRefusal::Marked
  { refusal, findings }` in `io/wire.rs`, which crosses as the refusal it
  carries, under its code, with `findings` beside its fields. Core then never
  names a kernel type. A Collapse that opens never runs Edit's check.

### Web

- **Wire (`foldEngineIoWire.ts`).** `findings` beside a refusal that comes
  after the derive: core's `collapse_not_flat_at_vertex`, typed, and the
  import's, which carry their other fields untyped. No new code (D1). The
  findings are `OristudioCpDiagnosticEntry` as they are, less `message`: a
  refusal crosses without its sentences (found in the build).
  - Edit's diagnostics modules (`severity.ts`, `geometry.ts`,
    `CpDiagnosticGlyph`) take an entry without its `message` too
    (`CpDiagnosticFinding`): a type-only widening, since none of them reads
    the sentence (found in the build).
- **`useFoldCreaseCollapseTool`.** `collapseProblem` reads the findings
  beside any refusal. A point the refusal names that no finding covers is
  marked after them by D4's rules. `marked` stays for the other refusals.
  - The window's words follow the refusal: a vertex for core's and the
    import's "not flat-foldable" (read by the findings, see below); "No layer
    order fits" for `import_no_order`, with the findings drawn beside its
    dots (found in the fix: a big-little-big vertex on the paper's edge,
    which core does not check, reaches the import, whose layer order
    refuses it).
- **`useFoldCreaseCollapseMarks`.** Build marker geometry for each pane with
  `buildCpDiagnosticMarkers`, `buildCpDiagnosticWedges` and
  `resolveCpDiagnosticToneColors`, keyed by theme.
  - The crease pattern draws it as Edit does.
  - The folded pane draws the same markers at `sheetToScene`, without wedges
    (D3). A big-little-big vertex there is Edit's pentagon, the shape Edit
    gives one it has no wedges for. The markers hide with the pane's other
    marks while the model turns in 3D, is posed or has its order reviewed.
  - A vertex refusal no longer draws the red dot.
- **`PaperPane`.** Add optional `diagnosticMarkers` and `diagnosticWedges`
  props, passed to the renderer as `CreasePatternWebglCanvas` passes them.
  `FoldPane` and `FoldCanvas` pass them down.
- **Window (`creaseCollapseToolWindow.ts`).** The `vertex` sentence counts
  the vertices, with the glyphs of the shapes present beside it (D5). The new
  keys need all 8 locales.
- **A new crease that ends inside the paper.** Check4 calls it an odd number
  of folds (a triangle). When every finding sits on a new line's end, the
  window keeps "A new crease ends inside the paper here."
  - Built as: every finding is an odd number of folds at a point where one
    fold ends alone, counting the folds once the Collapse folds
    (`collapseFolds`). Then the window says a crease ends inside the paper, a
    new one's when each point is a new line's end (found in the build).
  - Why not the end alone: a new fold that ends on a fold (a T) is a new
    line's end too, and Check4 marks it the same way. Read by the end alone,
    the window would say a crease ends inside the paper where three folds
    meet. A T is counted as a vertex like any other.
  - With no findings beside it, core's rule says which (its `ends` is a fold
    ending alone).
  - Left as it is (found in the fix): a vertex the Collapse touches on an
    imported design whose coordinates are a hair off is marked too, so a new
    crease ending inside the paper there reads as the counted sentence
    rather than "A new crease ends inside the paper here."
- **Module placement.** Fold already imports `PaperPane` from
  `cp-workspace/surface/`, and the diagnostics' pure modules come the same
  way. Moving them to a shared home is optional, and a change of its own.
- **Analytics.** None new: this changes feedback inside an existing tool.

### Decisions (recommended; D1 and D2 settled by Phase 0)

- **D1, gate: findings mark without refusing, and the import decides.**
  - The plan's first choice was that a finding refuses the Collapse, since
    each finding should be a vertex that can't fold flat. Phase 0 found Edit's
    check marking flat states that already landed, so it took the plan's
    fallback.
  - Core's own check and the import decide whether a Collapse opens. When
    either refuses, its refusal carries every finding, and the panes mark
    them in Edit's shapes. A Collapse that opens shows none of them.
- **D2, scope: mark only the vertices this Collapse touches.**
  - The plan's first choice was the whole pattern, as Edit checks it. Its
    premise, that landed states raise no findings, was false: Edit would
    mark a Collapse at vertices it never touched, up to 42 of them.
  - Everywhere it does not add, take away or re-letter a fold, the folds are
    the parent's, which folded flat. Scoping alone would not have made
    refusing safe: a Collapse crease crossing a crease a hair off can be
    marked and still fold flat. So both fallbacks go together.
- **D3, the folded pane.** The same markers, without wedges: the wedges
  point along creases, which lie on top of each other once folded. Edit has
  no folded pane to copy.
- **D4, refusals Edit's check doesn't cover.** Collapse then speaks one
  vocabulary:
  - The import's "not flat-foldable" and "ambiguous overlap" carry points.
    Draw them as Edit's generic ✕ rather than the red dot.
  - "No order fits" has no point and stays a sentence.
    - Found in the build: it does carry points, a witness inside each face
      the order search could not place (`refused_order`). They are not
      vertices, so they keep the red dot.
  - If core's own vertex refusal ever speaks, it draws its rule's shape:
    crease ending alone → triangle, Maekawa → square, Kawasaki → circle.
    - Since D1 it decides, so it speaks whenever the letters don't fold at
      a vertex inside the paper; its shape is drawn only where none of
      Edit's findings covers its point.
- **D5, no list.** Use one counted sentence with the glyphs of the shapes
  present, rather than Edit's HUD.

## Affected Areas

- `crates/oristudio-cp/src/lib.rs`: `check_camv_diagnostics`, and the
  `CheckCamv` arm calling it.
- `crates/oristudio-fold/src/collapse.rs`: the derive split.
- `crates/oristudio-fold/src/kernel.rs`, or a sibling module under the
  `kernel` feature: `collapse_flat_findings`.
- `crates/oristudio-fold-wasm/src/io/imports.rs` (`open_collapse`) and
  `io/wire.rs` (`IoRefusal`).
- `apps/web/src/fold/engine/foldEngineIoWire.ts`
- `apps/web/src/fold/creaseCollapse/useFoldCreaseCollapseTool.ts`,
  `useFoldCreaseCollapseMarks.ts` and `creaseCollapseToolWindow.ts`
- `apps/web/src/cp-workspace/surface/PaperPane.tsx`
- `apps/web/src/components/fold/canvas/FoldPane.tsx` and `FoldCanvas.tsx`
- `apps/web/public/locales/*/tools.json`

## Checklist

- [x] Phase 0, before building. For every flat state in the local Fold files
      (read in place, never copied into the repo), build this check's model
      (its folds and border) and run Edit's check.
  - [x] Count the states with any finding (expect none) and time the
        largest. 8,335 landed flat states from about 800 files: 128 of them,
        in 4 files holding 3 imported 22.5° designs, carry findings at 73
        distinct vertices, up to 42 in one state. Every one is Angles or
        BigLittleBig with Maekawa holding (colour Correct), none on the
        border. Kawasaki sums run 5.4e-8° to 1.55e-5° (median 2e-6°),
        against Check4's 1e-6°; the engine's own check allows about 5.7e-5°.
        Engine-made sequences (19,120 states) and the 105 landed Collapse
        steps give none. Flipping the letter of a fold with an end inside the
        paper, or dropping that fold, was marked at that end every time
        (5,472 of 5,472 each). The largest pattern (1,757 creases) takes
        about 1.2–1.3 ms native.
  - [x] Settle D1 and D2 with the result: a finding there is a Check4 false
        positive, or a Fold bug. False positives: coordinate noise that
        arrives with imported designs (Edit's check on their stored patterns
        marks the same), not a bug in the new code. Both fallbacks taken.
- [x] `oristudio-cp`: `check_camv_diagnostics`, with the `CheckCamv` arm
      calling it. Edit's CAMV tests and its Oriedita parity tests pass
      unchanged.
- [x] `oristudio-fold`: the `derive` split (no behaviour change; the existing
      Collapse tests pass unchanged).
- [x] `oristudio-fold` `kernel`: `collapse_flat_findings`. Tests:
  - [x] a crossing new mountain is a square (Maekawa);
  - [x] a big-little-big case gives wedges;
  - [x] an edge vertex is checked;
  - [x] a new fold short of the edge is a triangle;
  - [x] a new fold from edge to edge gives nothing at its ends;
  - [x] a fold ending on a precrease is a triangle, and precreases alone give
        nothing;
  - [x] a Collapse that folds flat gives nothing;
  - [x] the findings equal Edit's `CheckCamv` on the same pattern drawn in the
        kernel directly.
- [x] `oristudio-fold-wasm`: the refusal, with its findings in sheet points,
      and a JSON shape test.
- [x] Web wire and tool: findings replace the dot for vertex refusals.
- [x] `PaperPane`: marker and wedge props reach the renderer.
- [x] Marks hook: the crease pattern as Edit draws it; the folded pane without
      wedges; D4's ✕ and rule shapes.
- [x] Window: the counted sentence with glyphs; i18n extract, translate,
      stamp and check.
- [x] Validation:
  - [x] `cargo test -p oristudio-cp`, `cargo test -p oristudio-fold --features kernel`
        and `cargo test -p oristudio-fold-wasm`, each on its own (a feature
        flag given beside several packages applies to all of them);
  - [x] the new tests under `cargo test --workspace --test …` (key order
        differs in a workspace build);
  - [x] the vitest files touched, then `tsc` and ESLint;
  - [x] `build:oristudio-fold-wasm` before the browser check.
- [x] D1 and D2's fallbacks, after Phase 0:
  - [x] `oristudio-fold`: `CollapseDerived::changed` and `touches`;
        `collapse_flat_findings` keeps the findings at vertices the
        Collapse touches. Tests: a parent vertex nudged so that Check4 marks
        it and the engine's check passes is marked only by a Collapse that
        touches it; what a Collapse touches.
  - [x] `oristudio-fold-wasm`: `IoRefusal::Marked` replaces
        `collapse_not_flat_at_vertices`. Tests: the nudged vertex as a FOLD
        import, where a Collapse touching it opens and lands, and one
        elsewhere is refused with its own vertex marked alone; core's and
        the import's refusals carry the findings, in the wire's shape.
  - [x] Web: the code retired; `collapseProblem` reads `findings` beside any
        refusal; tests moved to the codes the engine now sends.
  - [x] Validation re-run: the Rust tests above, `cargo fmt`, clippy, the
        vitest files touched and the Collapse wasm suites, `tsc`, ESLint,
        Prettier, and `build:oristudio-fold-wasm`.
- [ ] Browser on the dev server, with the owner's example opened in place and
      never committed:
  - [ ] markers sit at the right vertices, in the shapes Edit shows for the
        same pattern;
  - [ ] they clear as the Collapse is completed;
  - [ ] both panes, both themes.
