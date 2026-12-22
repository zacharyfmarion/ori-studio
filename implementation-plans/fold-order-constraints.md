# Fold: Edit a Collapse's layer order in the Layer order dialog

## Goal

When a Collapse lands in several layer orders, the Fold tool window's
**Choose layer order** view lets you page through them (‹ Order n of m ›),
which is useless when there are thousands or millions, or when the search
stopped short ("Search incomplete. More orders may exist."). Add **Edit
layer order…** to that view: it opens the Layer order dialog (the one Import
CP, Adjust order and Edit use) on the order on screen, and its **Apply adds the
Collapse in the order the dialog shows**, as Use this order adds the one on
screen. Cancel goes back to the chooser with nothing changed.

Only a Collapse offers it. A single fold (valley, mountain, squash, reverse,
sink…) has few ways to land, and its ‹ › is the right tool; opening the dialog
from one would also be a second way to rearrange the model, which is Adjust
order's job alone. A Collapse is different: it chooses its whole order, every
layer of the paper it collapses, so the dialog offers nothing the ‹ n of m ›
does not — only the orders its search never reached as well.

## Approach

1. **Engine, the opening** (`oristudio-fold-wasm` `io::collapse_order`): the
   state the order on screen lands (`Imports::collapse_state`, the held
   Collapse's pattern with that order, as its op lands it), opened as Adjust
   order opens a state (`reorder::opening`: Edit's fold of its crease pattern,
   faces matched with the state's many to one across its flat creases, the
   order drawn as `shown`, the look). Import CP's opening cannot serve: a
   Collapse keeps its parent's flat creases, which Edit folds into other faces
   than the pattern's, so its one-for-one match refuses. Nothing is held.
2. **Engine, the pick**: on the same state, check the digest, take Apply's
   relations as seeds (`reorder::decided`, which must decide every pair), and
   answer the Collapse's op for that order (`Imports::collapse_op_of`), built
   as `collapse_op` builds the order on screen's: the same stretches, lines
   and held point, the order by witnesses. Nothing lands: the tool commits it
   as Use this order commits one, so the step is what its replays land.
3. **Wasm**: `collapse_layer_opening(import, choice)` and
   `collapse_pick_layer_order(import, choice, digest, relations)`.
4. **Web**: the Collapse tool says which order is on screen (`orderShown`); a
   pure module (`fold/creaseCollapse/creaseCollapseLayerOrder.ts`: the
   request, the answer) and a hook (`useFoldCreaseCollapseConstraints.ts`:
   open, pick, commit, busy and failed) that the canvas binds;
   `FoldOrderChooser` draws the entry; the commit is `acceptOrder`'s with the
   op the dialog chose (`acceptCollapseOrder`). Apply-unchanged commits the
   order on screen, as Use this order would.
5. **Words and analytics**: the button says Adjust order's **Edit layer
   order…**, the same string, as it opens the same dialog; its notes in
   every locale; the dialog's `surface` gains `fold_collapse`; `fold order
   resolved` gains `via` (`pager`/`dialog`).

Not in this change: every other review (a fold's orders, Repeat's source
orders), Import CP's chooser (it opens the dialog already), and a Collapse that
lands in 3D (one order, and the dialog is flat only).

Known limits: on a model whose Edit faces merge across flat creases the dialog
can offer fewer orders than ‹ › lists, as it can for Adjust order; an
interleaved Edit pair refuses the open (`faces_differ`), as it does for Adjust
order. A refused open says so under the button and leaves the arrows.

## Affected Areas

- `crates/oristudio-fold-wasm/src/io/collapse_order.rs` (new), `io/imports.rs`
  (the Collapse's state and op, shared with `collapse_op`), `io/reorder.rs`
  (Adjust order's match and pick, shared), `io/bindings.rs`
- `apps/web/src/fold/engine/` (io calls), `workers/foldSequenceWorker.ts`
- `apps/web/src/fold/creaseCollapse/`, `fold/canvas/useFoldCanvasVerbs.ts`,
  `components/fold/orders/FoldOrderChooser.tsx`, `components/fold/FoldToolWindow.tsx`,
  `components/fold/canvas/FoldCanvas.tsx`
- `apps/web/src/lib/layerOrder/layerOrderRequest.ts`, analytics surfaces
- Locale catalogs, `docs/analytics.md`

## Checklist

- [x] Engine: Collapse opening and pick; round trip over every order of a
      Collapse with four (the opening is Adjust order's of the landed state;
      every Apply, from every order, is the ‹ n of m ›'s op for that order)
- [x] Wasm bindings
- [x] Web: engine calls, request/answer module, hook, chooser button, canvas
      wiring, commit
- [x] Words in every locale; analytics surface and `via`; docs
- [x] Web tests (chooser, module, hook); lint, typecheck, Rust tests
- [x] Browser check: a Collapse with many orders (328 on a book with four
      flaps), constrain in the dialog (328 → 164), Apply adds the order it
      shows; a swivel's review has no button
- [x] First version, built for every fold's review, taken back to Collapse
      only (its held pairs in the dialog removed with it)
- [x] The button renamed from Add constraints… to Edit layer order…, Adjust
      order's string (2026-12-21)
