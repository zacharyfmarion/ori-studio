# Fold Collapse: Hold still, and the paper that stays by default

## Goal

A Collapse lands wherever its parent's root paper ends up, because it is an
Import CP after the parent (`ImportTarget::After`: "the view kept, the root
continued"). When the collapse moves that paper — the ear of a rabbit ear, in
the owner's test file — the whole model swings round it, and the step lands
turned compared with the tool that made the same fold (Rabbit ear keeps its
larger side still).

1. **A better default.** Keep still the paper that leaves the most of the
   sheet where it was. Rabbit ear's rule, for any collapse.
2. **A Hold still pin in Collapse's window**, the pin of the Layer order
   dialog and Edit's Held face row. Press it, click the paper that should stay
   put on either pane, and the preview lands again at once.
3. **Stored as a point on the paper**, never a face id. Fold Insert (#799)
   puts a precrease in above a later Collapse and replays it; a face id
   renumbers when the precrease cuts faces, a sheet point names the same
   paper.

## Approach

### Decisions

- **D1, the pin.** One icon button at the left of the window's footer, beside
  Cancel and Collapse: no new row (New mode's window already scrolls 18 px at
  1280×820). Pressed, it arms a pick and the instructions read "Pick the face
  that stays put" (the dialog's words and keys). A click on paper on either
  pane holds the paper under it; the pick is one step of Collapse's own Undo,
  and the pin turns itself off (tool rules 19 and 20). It is offered once the
  creases fold flat and not while a layer order is chosen.
- **D2, the default.** The pieces are the paper that moves as one: the
  collapsed pattern's faces grouped by how each moved from where the parent
  had it (`I_new ∘ I_parent⁻¹`, equal within the minimum feature). The piece
  with the most paper (sheet area) holds still. Ties, in turn: the piece the
  parent's root is on (today's rule), the piece lowest on screen, the one
  furthest left, the first by face. When the root's piece is the biggest
  nothing changes.
- **D3, what is stored.** `heldAt`, a sheet point, on every Collapse step made
  from now on: the point picked, or for the default a point inside the
  largest face of the piece chosen. Absent, as on every step saved before,
  the old rule lands it, so old steps keep their bytes, their `fh1` and their
  landing. A build that does not know the key locks the step, as it locks
  new lines.
- **D4, the engine.** `ImportTarget::Holding` holds after any flat state, not
  only the sheet: the pattern's face under the point is the root, kept where
  the parent has the paper there. The parent's face is the one under the
  point, or, when the point lies on a crease of the parent, the one under the
  middle of the root face the import's own rule chose, so the two agree. A
  new `HeldPoint::MostPaper` asks for D2's point, worked out from the
  pattern's isometries before the layer order is built, so the expensive
  part runs once.
- **D5, Import CP.** Nothing changes for what the app sends: a `cp-jump`
  after a step is still opened without a held point. A stored `cp-jump`
  whose `heldAt` lands after a step — only Fold Insert can make one, by
  putting a precrease in front of a first import — is now held, so it lands
  as it did before the insert.
- **D6, Fold Insert.** `foldOpPoints` (on #799's branch) must visit a
  Collapse's `heldAt` with the role `paper`, as it visits a `cp-jump`'s.
  Whichever of #797 and #799 merges second adds it. A Collapse with `heldAt`
  then no longer drifts when the insert changes which face is the root (46
  of 866 Collapse steps in the external corpus drifted).

### What the window and the panes show

- The pin is pressed while armed. Disabled with nothing landed, while an
  order is chosen, and in a read-only sequence.
- While armed, the piece under the pointer is lit, and the piece held is lit
  as picked, on both panes, through the region tints a rabbit ear's stayer
  pick uses (`FoldOverlayRegions`). On the folded pane a piece is the cells
  its paper lies in, each lit once however many of its layers stack there, so
  the tint never buries the paper.
- Once landed, one dot marks the middle of the face held, on both panes, in
  the held-face ink (`--face-pick`, ringed in the ground), as in the dialog.

### Engine and bridge

- `oristudio-fold`: `import/hold.rs` — the pieces of a pattern against its
  parent, D2's choice, and the root a held point picks after a step.
  `Collapsing::holding(parent, named, hold)` with `CollapseHold::{Root, At,
  MostPaper}` (`Collapsing::new` keeps today's rule, `CollapseHold::Root`);
  `Collapsing::held()`; `Collapsing::pieces(parent)`;
  `collapse(parent, named, held_at, stored, limits)`.
- `oristudio-fold-wasm`: the `collapse` op's `heldAt` (left out when none);
  landing passes it; `collapse_open(state, named, limits, held)` takes a
  point, or nothing for the default — last, so a caller from before it gets
  the default — and its answer carries `held: { at, pieces, piece, root }`:
  the point whose paper holds still (the parent root's witness when no point
  held), the pieces as one sheet point per face, the piece held and the
  piece the parent's root is on.
- `cp-jump` landing passes its `heldAt` after any flat state (D5).

### Web

- `FoldCollapseOp.heldAt?`, read and written; the key joins the allowed set.
- Tool state: `collapseHold` (the point picked, or null for the default) in
  each Collapse edit, so Undo and Redo take it back; `collapsePinning` (the
  armed pin), let go with the rest.
- The tool asks with the point or null; its key includes it; a hit while
  armed is a face pick (`collapseHoldHit`), on either pane.
- Analytics: `fold step added` for a Collapse gains `hold`: `picked`,
  `default_root` (the default held the root's piece, as before) or
  `default_other`.

### Not in this PR

- A pin for Import CP after a step.
- Re-pinning old Collapse steps (no `heldAt`) when Fold Insert replays them:
  #799's re-seat could write the old root's witness as `heldAt`.

## Affected Areas

- `crates/oristudio-fold/src/import/{mod.rs,hold.rs}`, `collapse.rs`,
  `tests/collapse.rs`
- `crates/oristudio-fold-wasm/src/io/{collapse.rs,imports.rs,wire.rs,bindings.rs,jump.rs}`,
  `tests/collapse.rs`
- `apps/web/src/fold/document/{foldSequenceDocument.ts,foldSequenceFile.ts}`
- `apps/web/src/fold/engine/{foldEngineIoCalls.ts,foldEngineIoWire.ts}`,
  `workers/foldSequenceWorker.ts`
- `apps/web/src/fold/creaseCollapse/*`, `fold/tools/foldToolState.ts`,
  `fold/tools/foldToolWindow.ts`, `components/fold/FoldToolWindow.*`,
  `components/fold/canvas/FoldCanvas.tsx`, `fold/canvas/*Inks*`
- `apps/web/src/analytics/trackFold.ts`

## Checklist

- [x] Engine: hold after any flat state (D4), with the root/parent agreement
- [x] Engine: pieces and `HeldPoint::MostPaper` (D2)
- [x] Engine: `Collapsing` with a hold; tests (default, tie-break, pin,
      point on a crease, replay, an inserted precrease through the point)
- [x] Bridge: op `heldAt`, open with a hold, answer's `held`, cp-jump (D5)
- [x] Web: op type and file; engine calls
- [x] Web: tool state, Undo/Redo, the pin and its pick on both panes
- [x] Web: window footer pin, armed instructions, regions and the dot
- [x] Analytics `hold`
- [x] Checks: cargo fmt/clippy/test, wasm build, lint, tsc, vitest, i18n
- [x] Browser: the owner's file (never committed) lands with a side still
      by default, and the pin holds the lower side as step 3
- [x] PR #797 body and memory
