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
  - Two vertex checks then exist. In the browser Edit's runs first, so it is
    the one the user sees, and core's speaks only if Edit's passes something
    it refuses.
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
    mapped back to the sheet by `KernelFrame::to_sheet`.
- **`oristudio-fold-wasm` `open_collapse`**: after the derive, when there are
  findings, refuse with a new `IoRefusal` variant in `io/wire.rs`:
  `collapse_not_flat_at_vertices { findings }`. Core then never names a
  kernel type. Otherwise it runs as today.

### Web

- **Wire (`foldEngineIoWire.ts`).** Add the new refusal code. Its `findings`
  are `OristudioCpDiagnosticEntry` as they are, less `message`: a refusal
  crosses without its sentences (found in the build).
  - Edit's diagnostics modules (`severity.ts`, `geometry.ts`,
    `CpDiagnosticGlyph`) take an entry without its `message` too
    (`CpDiagnosticFinding`): a type-only widening, since none of them reads
    the sentence (found in the build).
- **`useFoldCreaseCollapseTool`.** `collapseProblem` reads the findings.
  `marked` stays for the other refusals.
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
- **Module placement.** Fold already imports `PaperPane` from
  `cp-workspace/surface/`, and the diagnostics' pure modules come the same
  way. Moving them to a shared home is optional, and a change of its own.
- **Analytics.** None new: this changes feedback inside an existing tool.

### Decisions (recommended)

- **D1, gate.** A finding refuses the Collapse, and the refusal carries every
  finding.
  - Each finding is a vertex that can't fold flat, and the import would
    refuse anyway, later and less precisely.
  - Phase 0 checks this is safe. If Edit's check marks a state that already
    landed, findings mark without refusing, and the import decides.
- **D2, scope.** Check the whole pattern, as Edit does.
  - The parent folded flat, so only vertices this Collapse touches can give
    new findings. Phase 0 confirms that landed states raise none.
  - If some do, mark only the vertices this Collapse touches.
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

- [ ] Phase 0, before building. For every flat state in the local Fold files
      (read in place, never copied into the repo), build this check's model
      (its folds and border) and run Edit's check.
  - [ ] Count the states with any finding (expect none) and time the
        largest.
  - [ ] Settle D1 and D2 with the result: a finding there is a Check4 false
        positive, or a Fold bug.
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
- [ ] Browser on the dev server, with the owner's example opened in place and
      never committed:
  - [ ] markers sit at the right vertices, in the shapes Edit shows for the
        same pattern;
  - [ ] they clear as the Collapse is completed;
  - [ ] both panes, both themes.
