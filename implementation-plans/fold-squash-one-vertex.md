# Fold: Squash read wider at one vertex

## Goal

Squash refuses some flaps that fold as one squash at one vertex with today's
clicks:

- walls of two plies each that do not nest: each outer ply folded onto its
  own wall's inner one on the flap's far edge, only the inner two joined
  across the opening, on the spine. The top two plies share a crease, so the
  squash reads them as a two-layer flap, held off its hinge
  (`squash_flap_not_free`), and opening 2 is `opening_outside`. When the top
  ply also runs on across the hinge, held beyond it, it must fold there.
- nested walls whose lower wall is closed at the spine's far end. The squash
  reads the flap at the spine's first end along its line; when that is the
  closed end, the "hinge" there is the lower wall folded on itself and the
  flap is held off it (`squash_flap_not_free`). The mirrored flap can land
  only because its first end happens to be the other one.

Three steps in the private Fold corpus are these. Widen the reading so they
land exactly, with the same clicks and the same stored op, and leave every
squash that reads today reading as before.

## Approach

A fourth reading in `squash_flap`, after today's, the pockets' and the
closed pocket's, tried only where all of them are refused
(`compound::squash_wider`):

- **Either end of the spine**: both ends with a hinge are read, not only the
  first along the spine's line.
- **Walls that need not nest**: the first 2m layers whose upper m and lower m
  are joined only by folded creases on one line, the spine. A wall's plies may
  be joined among themselves anywhere. The walls are the least 2m layers that
  read free and uncovered opened between them; an opening asked opens those
  walls elsewhere, as today.
- **Bounded by its hinge**, as a drawn hinge is: paper beyond the hinge line
  stays and an upper wall running on across it is cut there.
- Both walls must be held along the hinge from the vertex by paper outside
  the flap (the lower folded over it, the upper folded or flat beside it): a
  wall folded on itself is no hinge, and an upper wall held by its spine
  alone is still refused.
- Exactly one end must hold. Only for an inferred hinge.

The motions, creases, checks, analysis and stored op are the squash's own.
No UI change: the tool already offers the openings that land and reads the
analysis' layers.

## Affected Areas

- `crates/oristudio-fold/src/compound/squash_wider.rs` (new), `squash.rs`
  (the fallback, `Vertex::bounded`, `Reading::vertex`), `compound/mod.rs`.
- `crates/oristudio-fold/tests/squash_wider.rs` and three synthetic fixtures
  in `tests/vertex/cases.rs`: a pleat of four wedges round an edge's midpoint
  (square, and a sheet whose slanting edge leaves the top ply running across
  the hinge), and a kite's point folded over.

## Checklist

- [x] Diagnose each refusal at the step's parent; confirm each is a squash at
      one vertex.
- [x] The wider reading, tried only where every reading today is refused.
- [x] Synthetic tests: pleated walls (square and mirror), an upper wall cut
      along its hinge, a flap closed at its point read at the other end
      (and mirror); each refused before the change.
- [x] Existing squash tests and the seeded campaign pass; the 3,000-draw
      campaign checks every new landing and changes no draw that landed.
- [x] The three steps land with 0 differences on every later node (local
      swap scripts, outside the repo), and every model in the private Fold
      corpus replays OK, as on main.
- [x] Rust fmt, clippy, tests; web lint, typecheck and squash vitest.
- [x] One synthetic case made with the Squash tool's clicks in the app.
