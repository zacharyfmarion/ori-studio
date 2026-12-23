# Swivel where its creases meet at a folded edge's end

## Goal

A swivel on a folded edge only folds where its creases cross the folded
edge inside its run. Some diagrams swivel where the creases meet at the
run's end: the point where the folded edge stops and other paper carries
on. Found on an owner model (a singing cardinal, Fold step 28, against
steps 20→21 of its diagram; the file is never committed).

In that model, the roof's two slanted edges are folded edges that end at
the apex. Step 20 swivels each side about the apex:
- The front layer takes a valley 22.5° off the center line and a mountain
  on the existing 45° crease.
- The layer behind takes a valley on that 45° line.
- The roof edge opens flat.

Every way of naming that fold is refused today:
- **Edge onto line**: the bisector meets the folded edge exactly at its
  end (`swivel_misses_fold`).
- **Valley and mountain, the diagram's lines**: several folded edges end
  where the lines meet (`swivel_line_meeting`).
- **Valley and mountain, along one line**: the valley on the layer behind
  and the mountain in front, both on the 45° crease. Two lines on one line
  meet nowhere (`swivel_line_meeting`).

A throwaway change to the compiler (two spots) landed diagram step 21 with
Edge onto line. Zach (2026-12-08): build all three, in one draft PR.

## Approach

**Shared compiler** (`compound::folded_swivel`):
- A fan whose vertex is an end of its folded edge's run (`FoldFan::at_end`)
  has no half of the folded edge that stays.
- `two_layers_of` finds the paper that stays beside each new crease by the
  piece whose corner at the vertex runs along that crease, on its far side.
  There is no half of the folded edge to probe toward.
- That paper may be two parts at an end: the two layers are not joined
  across a half that stays. Each part stays; a wedge joined to either is
  held.
- In the middle of a run nothing changes: the bisector probe, and one part.

**Edge onto line** (`compound::swivel_on_edge`):
- The bisector may meet the run exactly at one of its ends (within `TOL`).
  The vertex snaps to that end.
- A crossing inside the run is still preferred. Every swivel that resolves
  today resolves to the same vertex.
- At an end the whole run opens, so the part of the edge that moves is the
  one on the run's side of the swivel's crease (inside a run it stays the
  half toward the vertex's foot). An edge with no part there stays, and is
  refused as before (`swivel_edge_stays`).
- A crossing that makes no swivel at all (its crease too steep, say) gives
  way to the next; only when none does is the first one's refusal given.
  On a roof whose apex lies inside the paper (the waterbomb base) the other
  bisector crosses the slope, too steeply, and used to win.

**Valley and mountain** (`compound::swivel_valley_mountain`):
- `build` takes where the lines meet, and whether that may be a run's end.
  At an end, `opens` is the run.
- The diagram's lines: after every existing reading refuses (on the edge,
  the hinge end, through the point), the folded edges that end where the
  lines meet are tried, each with its vertex at that end. Exactly one that
  compiles folds; several stay `swivel_line_meeting`.
- Along one line: two lines on one line name the swivel whose crease
  behind and front layer's `c` run along it, read behind and open
  (`c = s`, `b = 2s`). Where it meets a folded edge is found along the
  line: each folded edge it crosses is tried, then, if none compiles, each
  run it ends on. Exactly one that compiles folds; several stay
  `swivel_line_meeting`. Other readings of two lines on one line stay
  refused. Abrashi's swivel named this way stays refused: its line runs on
  past the vertex across a second folded edge, where a swivel compiles too.

**Web**: the tool asks the engine. Edge onto line names its landing line
by Two points where no crease is drawn. The readings query must not default
to a reading that does not fold.

Found in the browser, left for a follow-up: with the diagram's lines, the
valley's second click lands on the body, so the window opens on "Layer
behind". That reading folds too, but not the diagram's fold; "Front layer"
lands it.

## Affected Areas

- `crates/oristudio-fold/src/compound/folded_swivel.rs`
- `crates/oristudio-fold/src/compound/swivel_on_edge.rs`
- `crates/oristudio-fold/src/compound/swivel_valley_mountain.rs`
- `crates/oristudio-fold/tests/` (synthetic models only)
- `apps/web/src/fold/tools/vertex/` if the readings or refusal copy need it

## Checklist

- [x] Compiler: the paper that stays at a run's end, and two parts there.
- [x] Edge onto line at a run's end; module docs.
- [x] Valley and mountain: lines that meet at a run's end; module docs.
- [x] Valley and mountain: two lines along one line; module docs.
- [x] Engine tests on synthetic models (`tests/swivel_at_edge_end.rs`): the
      house (apex on the paper's edge) and the waterbomb base (apex inside
      the paper), both slopes, open and inside. Each input lands at the apex
      through the full gate, the edge on its target; all three land the
      same fold, layers and all. One line read in front or inside, and a
      meeting a hair from the apex, are refused. (Kawasaki and Maekawa at
      the vertex are left to the full gate: an apex on the paper's edge has
      no Kawasaki, and inside the paper it has more than four creases.)
- [x] The existing swivel suites pass; the one assertion of the old
      refusal (one line on Abrashi's and the kite swivels) now expects the
      kite swivels to land the same fold and Abrashi's to stay refused.
- [x] The owner's model, out of tree: all three inputs land diagram 21.
- [x] Every saved Fold sequence on this machine replays unchanged against
      main (703 files, 710 sequences, 15,725 steps; none differ).
- [x] Browser: each input on the owner's model, beside the diagram.
- [x] Draft PR.

## Validation

- `cargo fmt --check`; `cargo clippy -p oristudio-fold -p oristudio-fold-wasm
  --all-targets -- -D warnings`; `cargo test -p oristudio-fold -p
  oristudio-fold-wasm`.
- `npm --workspace @treemaker/web run build:oristudio-fold-wasm` before
  anything in the browser.
- The replay harness from `swivel-valley-behind.md` (scratch, not
  committed).
