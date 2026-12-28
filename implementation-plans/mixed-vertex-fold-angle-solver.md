# Solve fold angles by adding a crease and adjusting another

## Goal

Add an **Add crease and adjust one fold** mode to the crease-pattern editor’s **Solve fold angles** tool. A designer transcribing a folded model can identify a missing crease and one existing crease whose fold angle is uncertain. They pick the vertex and the existing crease. Ori Studio finds where the missing crease goes, how far it folds, and the signed angle the existing crease needs. The designer can compare solutions on the canvas and apply the chosen pair of edits in one undo step.

## Approach

### Where this fits

| Tool or mode | What the designer knows | What Ori Studio determines |
| --- | --- | --- |
| **Foldable Line** (shipped) | All existing crease directions and folds | Direction and fold of one extra crease, when one suffices |
| **Solve fold angles → Three existing creases** (shipped behavior, default mode) | Every crease direction and all but three folds | Three signed folds at one vertex |
| **Solve Undecided Creases** (shipped) | Crease geometry and some assignments | Fold angles it can infer across connected vertices or a selection |
| **Solve fold angles → Add crease and adjust one fold** | Which vertex to complete, which existing crease can change, and the remaining folds | The new ray’s direction and fold, plus the picked crease’s fold |

A ray’s *direction* here is its bearing on the unfolded sheet. Its length comes from the drawing tool’s normal first-hit rule. Closure applies at the picked vertex. The other end of the adjusted crease and the vertex where the new ray lands can acquire their own foldability diagnostics.

### Why the solve works

Wong’s §2 gives the ordered quaternion product for a vertex, §4 inserts a missing crease in each angular gap, and §5 varies three folds on fixed axes. Tachi independently gives the ordered rotation-matrix closure condition in Eq. 1. The mixed solve below is a derivation from those ingredients and the proposal in the screenshot. It uses the kernel’s signed identity convention and FOLD’s negative-mountain, positive-valley angles. [Wong, *3d Kawasaki’s theorem with quaternions*](https://theplantpsychologist.com/academics/quaternions/) · [Tachi, *Simulation of Rigid Origami*](https://origami.c.u-tokyo.ac.jp/~tachi/cg/SimulationOfRigidOrigami_tachi_4OSME.pdf) · [FOLD specification](https://github.com/edemaine/fold/blob/main/doc/spec.md)

1. Build the angularly sorted fan of rays incident to the vertex. Accept an assigned or undecided crease as the adjustable ray. Every other folding ray must have a known angle. Reuse the solver’s source-line mapping, boundary test and unsplit-junction check.
2. For each open gap, including the wraparound gap, start the cyclic traversal immediately after it. Form the ordered product `P(r)` of the existing rays using the kernel’s left-multiplication convention, with `r` the adjustable crease’s signed fold. In this ordering the missing quaternion is `N(r) = inverse(P(r))`, since `N(r) P(r) = +1`. Rotating the traversal for each gap matters because the factors do not commute.
3. The adjustable quaternion occurs once. Its scalar part is proportional to `cos(r/2)` and its vector part to `sin(r/2)`. Hence the out-of-plane component is exactly `N_z(r) = a cos(r/2) + b sin(r/2)`, with `a = N_z(0)` and `b = N_z(π)`. For a regular gap enumerate `r/2 = atan2(-a, b) + kπ` within `[-π/2, π/2]`. Check both signed full-fold endpoints when applicable.
4. A root gives an in-plane quaternion `(w, x, y, 0)`. Recover a bearing with `atan2(y, x)` and a fold with `2 atan2(hypot(x, y), w)`. Also try the opposite ray with the opposite fold sign. Keep each reading strictly inside its own gap. Reject a wrong-sign lift requiring more than 180°, a duplicate ray, and a zero-fold insertion whose bearing is undefined. Apply the kernel’s endpoint tolerances and preserve distinct mountain/valley assignments.
5. Check the **actual edit**. Resolve the ray’s first stop, quantize folds at document precision, reconstruct the sorted fan from the segment endpoints the editor will store, and verify its signed closure residual against `CLOSURE_RESIDUAL_BAR_DEGREES` (currently 1e-6°). Deduplicate editor-equivalent edits and order candidates deterministically. Use the existing spherical-link verdict to identify a known local self-crossing in review. Stacking and reflex-sector results can be inconclusive.

**When the equation loses a constraint.** If both coefficients vanish, every adjustable angle passes planarity for that gap. The signed-fold bounds and gap membership still matter. For the exact case, split the half-angle interval where the missing quaternion’s scalar changes sign, its planar vector vanishes, or its ray meets a gap boundary. Test interval interiors and endpoints separately. A valid interval is a family, a valid endpoint alone is a discrete answer, and an empty interval contributes nothing. Distinguish near-singular coefficients from exact degeneracy and validate recovered candidates at storage precision. In v1, show isolated choices and flag any additional family. For a family alone, suggest setting the adjustable fold and using **Foldable Line**. This gives the designer a way to supply the missing choice.

### What the fixture experiment found

A standalone numerical check removed one ray, erased another ray’s fold, enumerated every gap, and compared the solutions with the original bearing and two signed folds. It rounded fold angles to the kernel’s 1e-7° storage grid and measured closure on each reconstructed fan. The Rust regression now repeats all 30 waterbomb repairs. WASM integration tests also exercise preview, first-hit clipping, splitting the receiving crease, and FOLD export and reload.

| Checked-in fixture | Ordered choices of missing and adjustable crease | Recovery of the original |
| --- | ---: | --- |
| Partly folded waterbomb, one degree-six vertex | 30 | 30 recovered as isolated solutions. Twelve choices had one candidate, four had two, and fourteen had three. Worst residual among candidates was below 8e-8°. |
| 90° box, three closed interior vertices | 70 | 56 recovered as isolated solutions. In the other 14, the missing ray’s actual gap had a degenerate planarity equation. The isolated-root pass alone cannot decide those cases. |

For a reproducible example, remove the waterbomb’s ray at bearing 90° in the fixture coordinates and free the fold on the 0° ray. All three rows below pass local closure. Only the first restores the original. The latter two give a designer different creases to draw, which is why review needs to show **both** edits. [Waterbomb fixture](../tests/fixtures/fold-angle/valid-waterbomb-vertex.fold) · [Box fixture](../tests/fixtures/fold-angle-3d/box_90.fold)

| New ray bearing | New ray fold | Adjusted fold on the 0° ray |
| ---: | ---: | ---: |
| 90° | −24.53833° mountain | +90° valley |
| −12.26917° | +180° valley | −90° mountain |
| 146.29722° | −38.62461° mountain | +59.93925° valley |

### Interaction and command behavior

The review toolbar frames the whole crease pattern in both solve modes. When the drawing extends beyond the editor pane, the frame follows its visible portion. Stepping through alternatives keeps the controls in place at the current pan and zoom.

- Put the two modes in the existing **Solve fold angles** tool options. In the new mode, pick **the vertex first**, then **the incident crease whose fold can change**. A segment has two ends, so picking the vertex explicitly resolves which one to close. An extra undecided crease gets a prompt to assign it or choose it as the adjustable crease if it is the only undecided one.
- Preview the new crease to its actual stop and replace the picked segment’s rendering with its proposed fold. Show the picked fold’s old and new values, the new fold’s signed angle, and any conflict with a remembered direction. An undecided fold reads “Undecided” as its starting value. Keep the existing completion option for stopping on auxiliary lines.
- Use the existing on-canvas review window and next/previous shortcuts. Require **Apply** even for a single candidate in this mode, because it inserts geometry and can change a mountain to a valley. Escape cancels. Explain a boundary vertex, an unsplit crossing, a ray with no valid stop, or no admissible solution with the corresponding reason.
- Commit the angle change and the clipped insertion as one native CP command. Preflight both edits before publishing either. The splitter can reindex lines, so resolve and update the chosen segment before inserting. Verify preview and Apply refer to the same candidate and document revision. Invalidate pending results on edit, undo, or mode switch. The existing signed-angle setter owns direction hints and zero-fold behavior. If the solution requires 0° on an undecided crease, the setter leaves it undecided. Explain that storage limitation and exclude that candidate from applicable repairs, since the resulting document could not verify the solved state.

## Affected Areas

- **Rust kernel.** Use `solve_k::solve_fan_at`, the quaternion primitives and closure/link checks in `checks_spatial.rs`, and the gap, ray-reading and stop logic in `solve_spatial.rs`. Share the relevant helpers at crate scope. Put the new command in `operations/native/`, register its native origin and preview/execute paths in `lib.rs`, and reuse the existing segment insertion and signed-angle writers. These are Ori Studio semantics. [Native-operation conventions](../PORTING.md#ori-studio-native-operations)
- **Shared web and desktop editor.** Add the option and operation mapping in `cpToolVariants.ts` and `oristudioCpToolSettings.ts`. Register the vertex-then-incident-line gesture in the CP input layer. Extend the hook and review model under `cp-workspace/foldAngleSolve/` to distinguish the replaced line ID from the added preview segment. Wire the new operation through the existing WASM command bridge, tool catalog, localized prompts and `cp tool used` analytics.

## Checklist

- [x] Check the source equations against the kernel’s product order and signed-angle conventions.
- [x] Exercise the mixed solve against known closed fans and record an example with distinct answers.
- [x] Land the pure Rust solver and fixture regressions. Cover signed ±180° endpoints, zero insertion, wraparound and reflex gaps, rays on gap boundaries, families with and without an admissible ray, and near-degenerate perturbations. Rotating the fan or reversing stored segment endpoints must preserve the physical answers.
- [x] Land the native command. Verify both edits, first-hit clipping, split topology and signed folds after a FOLD round-trip through WASM. Exercise the no-hit case and no partial writes on rejection through the native command.
- [x] Add the tool mode and branch review. Check single-answer and three-answer waterbomb repairs in Chromium, including the prompts, candidate stepping, Escape, explicit Apply, and one-step undo and redo. Cover family, hint and stale-preview outcomes and the default three-crease workflow in the solver and review tests.
- [x] Rebuild the CP WASM bridge. Run Rust formatting, workspace Clippy and tests, web lint, i18n, typecheck, unit tests, production build and prerender. The full web suite passed with 18,651 passing tests, 25 skipped and one expected failure. Chromium also verified switching back to the original mode and reviewing a three-crease solve. Applied edits use the existing `cp tool used` analytics with the new operation ID.
