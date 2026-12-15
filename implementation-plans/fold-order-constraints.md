# Fold: Add constraints to a fold's layer order

## Goal

When a fold lands in several layer orders, the Fold tool window's **Choose
layer order** view lets you page through them (‹ Order n of m ›), which is
useless when there are thousands or millions. Add **Add constraints…** to that
view: it opens the Layer order dialog (the one Import CP, Adjust order and
Edit use) on the order being previewed, and its **Apply lands the fold in the
order the dialog shows**, as Use this order lands the one previewed. Cancel
goes back to the chooser with nothing changed.

The dialog must only offer orders this fold can land in (`fold-reachable-orders.md`:
an order list is reachable orders, never every flat stacking). So everything
the fold has already decided is held fixed in the dialog, and only the layer
pairs this fold leaves to choose can be constrained. Its solution count is then
this fold's, and Apply never re-orders paper an earlier step placed (that is
Adjust order's job).

## Approach

**What "this fold leaves to choose" is.** Every order a compound fold (squash,
petal, rabbit ear, swivel, reverse, crimp, tuck, sink) lists is one completion
of the pairs its motion leaves free, stored with the step as a completion
witness (`choices.completion`, the pairs named by sheet points). A plain valley
or mountain fold's candidates are a landing (on top, or tucked under targets)
and a completion of what that landing leaves free; a pleat's, its resolution
and a completion. In every case the previewed step's `choices.completion` names
exactly the free pairs, so:

- the dialog holds every other pair as the previewed order has it, and offers
  the free pairs;
- Apply's order, read on the free pairs, is a new completion witness over the
  same faces; the step commits with the same op (landing, pleat resolution)
  and that completion, so its replay lands exactly the dialog's order.

For a compound fold that is every order it can land in. For a valley, mountain
or pleat it is every order within the landing previewed: which layers a flap
tucks under is still chosen with ‹ ›. A previewed step with no completion (its
landing decides everything) has nothing to constrain: the button is shown,
disabled, and its tooltip says why.

1. **Engine, held pairs in the dialog** (`oristudio-fold` `steer`):
   `LayerSource::hold(relations)` adds the host's decided relations as seeds
   beside the letters (Oriedita's upper is the solver's above). The session's
   deduction forces them, so they are never open pairs, subjects or objects,
   and Solutions counts only what they leave.
2. **Engine, the fold's opening** (`oristudio-fold-wasm` `io::fold_order`):
   on the state the preview landed, which the session already holds for the
   order on screen (no second landing), match its paper with Edit's fold of
   its crease pattern (Adjust order's `matched`, `StateFaces`) and resolve the
   stored completion's witnesses to the free state pairs. Answer Adjust
   order's opening (source, the previewed order drawn as `shown`, look) and
   `fixed` (`StateFaces::held_relations`): the shown relations of every Edit
   pair that holds a state pair the fold decides — an Edit pair is open only
   when every state pair in it is free — and of every Edit pair that shares
   no subface, which Apply never hands back (Oriedita's relations are over
   shared subfaces only).
3. **Engine, the pick**: on the same state, check the digest, take Apply's
   relations and the held ones as seeds (`Reordering::decided_by`, which
   must decide every pair), and write the free pairs as they now lie as a
   completion over the stored witness points, built as the chooser builds
   its own (`WitnessOrder::new`), so an unchanged Apply gives back the stored
   completion exactly. The commit lands it like any step, so a completion
   that did not replay would fail there, as any refused commit does.
4. **Wasm**: `fold_order_opening(state, completion)`,
   `fold_order_pick(state, completion, digest, relations)`, and
   `layer_open_showing(source, relations, limits, fixed?)` (last, optional).
5. **Dialog**: `LayerOrderRequest.fixed` (Oriedita relations over the source's
   faces), passed to the session's open; surface `fold_order`.
6. **Web, Fold**: a pure module (`fold/orders/foldOrderConstraints.ts`: the
   request, the answer) and a hook (`useFoldOrderConstraints.ts`: open, pick,
   commit, busy and failed) that the canvas binds; `FoldOrderChooser` draws the
   entry; the commit is `acceptOrder`'s, with the dialog's completion.
   Apply-unchanged commits the order previewed, as Use this order would.
7. **Words and analytics**: the button and its notes in every locale; the
   dialog's `surface` gains `fold_order`; `fold order resolved` gains `via`
   (`pager`/`dialog`).

Not in this change: Import CP's chooser (it opens the dialog already, the
canvas chooser is its fallback), Collapse's review and Repeat's source orders
(their orders are not a step's completion), 3D states (the dialog is flat
only: the button is not offered).

Known limits: a free pair that shares an Edit pair with a decided one is held
with it, so on a model whose Edit faces merge across flat creases the dialog
can offer fewer orders than ‹ › pages; a crease whose letter is derived rather
than drawn is held as the preview shows it; an interleaved Edit pair refuses
the open (`faces_differ`), as it does for Adjust order. A refused open says so
under the button and leaves the arrows.

## Affected Areas

- `crates/oristudio-fold/src/steer/source.rs` (held relations), `state_faces.rs`
- `crates/oristudio-fold-wasm/src/io/fold_order.rs` (new), `io/reorder.rs`
  (Adjust order's match and pick, shared), `io/bindings.rs`, `io/wire.rs`,
  `steer/sessions.rs`, `steer/bindings.rs`
- `apps/web/src/lib/layerOrder/layerOrderRequest.ts`, `layer-order/dialog/`,
  `layer-order/engine/` (open with fixed), analytics surfaces
- `apps/web/src/fold/engine/` (io calls, wire), `workers/foldSequenceWorker.ts`
- `apps/web/src/fold/orders/`, `fold/canvas/useFoldCanvasVerbs.ts`,
  `components/fold/orders/FoldOrderChooser.tsx`, `components/fold/FoldToolWindow.tsx`,
  `components/fold/canvas/FoldCanvas.tsx`
- Locale catalogs, `docs/analytics.md`

## Checklist

- [x] Engine: `LayerSource::hold`, session tests (held pairs forced, not open, count within them)
- [x] Engine: fold order opening and pick, tests on a fold with several orders (round trip, a changed free pair lands, decided pairs fixed)
- [x] Wasm bindings; dialog's open takes `fixed`
- [x] Web: engine calls, request/answer module, hook, chooser button, canvas wiring, commit
- [x] Words in every locale; analytics surface and `via`; docs
- [x] Web tests (chooser, module, hook); lint, typecheck, Rust tests
- [x] Browser check: a fold with many orders, constrain in the dialog, Apply lands it
