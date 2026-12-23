# Import CP lands on the side the Layer order dialog showed

## Goal

When Import CP opens the Layer order dialog (a crease pattern with several
layer orders), the step it lands should be seen from the side the dialog's
folded pane showed when Apply was pressed. Today the dialog's Side control is
a lens only: Apply hands back the order, the Rotate turn and a moved held face,
never the side, so a user who switches to Back and presses Apply still gets
the import seen from the front.

Zach, 2026-12-07: "when i select "back" face in the import modal for a crease
pattern (because there were multiple layer orderings) and then hit apply, the
fold workspace still imports the "front". Please make it so that it respects
the front / back selection".

## Approach

The side is stored the way the dialog's Rotate already is (row H11 of
`layer-order-dialog.md`: "a Fold import stores the imported step itself at the
turn, so there doesn't need to be a separate rotate step afterward"): on the
import step itself, with no Turn over step after it.

**What the dialog's other side is.** The folded pane draws a side's picture as
the host's side turned by the host's turn and then mirrored side to side
(`paneTurnDeg`; the kernel draws a fold's back as its front mirrored, x ↦ −x).
Fold's Turn over (`View::turned_over`, about the screen's vertical axis) is
the same mirror. So the step the dialog showed from the other side is the
import turned as Rotate left it, then turned over.

1. **Dialog.** Apply's outcome (`applied`, both kinds, and `unchanged`) gains
   `side`: the side the folded pane showed, when it is not the one its turn is
   measured from (`look.side`; after a hold the pin moved, that fold's rest
   side, as read from the held face's front, `seenSide`). Left out otherwise,
   as `turnDeg` is. A side writes no record, as a turn writes none: an Apply
   that only switched sides is still `unchanged`. The reducer's `apply` effect
   carries it (`appliedSide`, beside `appliedTurn`), and `useLayerOrderSettle`
   puts it on the outcome.
2. **Fold's adapter and flow.** `foldImportLayerOrderAnswer` passes `side` on.
   The flow hands the turn and the side to the engine before the pick, in one
   call (`importTurn(handle, turnDeg, side)`), or, after a moved hold, inside
   the pick's held move (`FoldImportHeldMove.side`), as the turn already is.
3. **Engine.** `Imports::turn(import, turn_deg, side)` sets how Fold shows the
   import absolutely: from the side it opened on, turned `turn_deg` as the
   dialog's Rotate turns it, then turned over when `side` is the other side.
   The held import keeps `turned_over` beside `turn_deg`; `rehold` does the
   same for a moved hold. `ImportedPattern::turn_over_view` turns only the
   view; no face, letter, order or stored point moves.
4. **Stored step.** `CpJump` / `FoldCpJumpOp` gains `turnedOver: true`: the
   step's view is the view of the step it lands after turned over side to side
   (as a vertical Turn over turns it), then turned `turnDeg` clockwise as the
   step is now seen — the same as a Turn over step followed by a Rotate step.
   Left out for none, as every step before it. Replay turns over, then turns.
   A 3D import never opens the dialog, so a 3D jump that says `turnedOver` is
   refused (the reader locks it, the engine refuses it), as `turnDeg` is.
   A build from before it reads `turnedOver` as an unknown key and keeps the
   step locked, so it is never misread.

**Scope.** Only Import CP acts on the side (Collapse from CP and Update from
CP import through the same flow, so they do too). The other hosts receive
`side` and keep Side as a lens, as today: Edit's Fold with layer order, the
Diagram step, Fold's Adjust order (whose op already says "its Front/Back only
looks at the paper") and the export. Whether those should follow the side too
is a separate question.

## Affected Areas

- `apps/web/src/layer-order/model/` — `layerOrderReducer.ts` (`appliedSide`,
  the `apply` effect), `layerOrderState.ts` (the effect's type).
- `apps/web/src/layer-order/dialog/` — `layerOrderDialogStore.ts` (the
  outcome), `useLayerOrderSettle.ts`, `useLayerOrderDialog.ts`.
- `apps/web/src/fold/io/` — `foldImportLayerOrder.ts`, `foldImportFlow.ts`.
- `apps/web/src/fold/engine/` — `foldEngineIoCalls.ts`, `foldEngineIoWire.ts`;
  `apps/web/src/workers/foldSequenceWorker.ts` and the session worker's types.
- `apps/web/src/fold/document/` — `foldSequenceDocument.ts`,
  `foldSequenceFile.ts` (read and write `turnedOver`).
- `crates/oristudio-fold/src/` — `import/mod.rs`, `unordered.rs`
  (`turn_over_view`).
- `crates/oristudio-fold-wasm/src/io/` — `imports.rs`, `jump.rs`, `wire.rs`,
  `bindings.rs`, `figure.rs`; `crates/oristudio-fold-wasm/src/keys.rs` (the
  bridge's list of the keys a `cp-jump` may carry: without `turnedOver` there
  the step lands but every replay refuses it as `invalid_input`).

## Checklist

- [x] Engine: turn a held import over, store `turned_over`, replay it
- [x] Engine tests: lands turned over, its look reads the other side, replays
      to the same state, the pin's case, a 3D jump that says it is refused
- [x] wasm binding, TS engine wrapper and worker take the side; the bridge's
      key list takes `turnedOver`
- [x] Document reads and writes `turnedOver`
- [x] Dialog: Apply hands back the side
- [x] Fold's flow lands from that side
- [x] Web tests (reducer, hold, dialog hook, adapter, flow, file, engine
      calls, and the flow over the built bridge: lands turned over, replays)
- [x] Browser check, before and after, on a pattern with several orders
- [x] Draft PR (#759)
