# Fold: a drawn squash hinge across walls of several plies

## Goal

The Squash tool's Line hinge refuses a flap that a diagram squashes in one
move: a corner flap doubled by a later fold through every layer, opened in
the middle and pressed flat about the flap's raw edge. Four plies lie there —
the flap and the paper under it, each wrapped round its own half behind by
the fold — but the top two share the corner's fold, so the squash reads them
as a two-layer flap. Held off the hinge by the fold behind, that flap is
refused `squash_flap_not_free` ("The flap is held elsewhere"), and no other
reading is tried for a drawn hinge. The Folded edge hinge lands a different
squash instead (the top two about the fold behind: the model's whole front).

The case comes from an owner's model (the squash before a petal fold); the
file is not committed. Make the drawn hinge land the
four-ply squash, and leave every squash that lands today as it is.

## Approach

- **A last reading for a drawn hinge** (`State::squash_drawn_plies_reading`
  in `compound::squash`), tried only where every reading before it is
  refused: the flap read again at the drawn hinge's vertex with walls of two
  plies or more — the least m ≥ 2 whose walls nest, the walls rule's own
  nesting test — then checked free and uncovered as every flap is. A squash
  that lands today is unchanged by construction: the reading runs only on a
  refusal, and refuses as before when it does not hold.
- **Walls rule**: `squash_walls` takes the least wall size to try, so the
  top two alone are skipped for this reading; `squash_base` is unchanged.
- **Inferred hinges** are left alone: their wider reading
  (`compound::squash_wider`) already reads walls of several plies under a
  top two that share a crease, with its own hinge test.
- **No bridge or UI change**: the analysis reports four layers, so the
  question's openings and the tool's Opens stepper work as for any
  several-ply squash (here only between the walls lands). No new op key.

## Affected Areas

- `crates/oristudio-fold/src/compound/squash.rs`: the reading, the walls
  rule's least size, module docs.
- `crates/oristudio-fold/tests/vertex/cases.rs`: `doubled_corner`, a
  synthetic stand-in (a square's corner folded up, then the square folded in
  half behind through it).
- `crates/oristudio-fold/tests/squash_drawn_plies.rs`: the squash's vertex,
  wedge, layers, images, creases, openings, mirror, replay and the vertex
  checks; the inferred hinge unchanged.

## Checklist

- [x] Reproduce on the owner's file (read-only, outside the repo): Line
      refuses `squash_flap_not_free`, Folded edge squashes the front half.
- [x] The reading, tried last and only for a drawn hinge.
- [x] Synthetic fixture: refused `squash_flap_not_free` on main, lands with
      the fix as a kite about the hinge (both mirror images).
- [x] Owner's case: the drawn hinge lands the diagram's next step.
- [x] Replay every local Fold file on main's engine and the fix's; no node
      changes (701 files, 708 sequences, 15,607 steps: identical status and
      fingerprint at every step).
- [x] Rust fmt; clippy and tests on the fold crates; the vertex oracle; fold
      wasm rebuilt; web squash tests.
- [x] The Line flow in the app on the owner's file, before and after.
