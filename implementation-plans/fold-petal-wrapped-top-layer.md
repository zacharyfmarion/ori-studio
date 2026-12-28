# Fold: a petal fold whose top layer is wrapped round the paper under it

## Goal

The Petal fold tool refuses a petal fold that a diagram makes right after a
drawn-hinge squash (`fold-squash-drawn-hinge-plies.md`): the squashed flap
with its kite's lower creases precreased through every layer, H through two
endpoints. It is refused as landing no flat model (`residual`), with H
precreased or not.

The flap's top ply is a corner folded up before the squash. It is wrapped,
on the corner's fold, round the square's paper under it, and that fold runs
across the flap below H. The petal fold reads the top layer as the corner's
ply alone. The corner's fold, a folded crease from the top layer that meets
H nowhere and runs along neither closed edge, counts as a closed edge, so
the paper wrapped behind it becomes both ends' second layer. That paper then
turns on the second layer's kite while the corner's ply turns on the top
layer's, and the fold between them tears.

The case comes from an owner's model (the petal fold after the squash); the
file is not committed. Make the wrapped paper lift with the top layer, and
leave every petal fold that lands today as it is.

## Approach

- **Wraps join the top layer** (`State::petal_flap` in `compound::petal`):
  - A folded crease from the top layer that lies below H and runs along
    neither end's closed edge is a wrap.
  - The paper across a wrap is grown into the top layer, and the closed edges
    and H's ends are read again, until no wrap is left.
  - The second layer, H's scoring and the kite checks then follow from the
    larger top layer as they do for any.
  - The old reading sent such paper to both ends' second layer. It was a
    default, carried over when each end got its own second layer, not a case
    that folded.
- **Same kite**: the wrapped plies fold on the top layer's kite, and the
  closed edges below H's ends unfold in both plies. Kawasaki at each end
  holds for both, because their closed edges lie on the same line.
- **No bridge or UI change**: the analysis lists more top faces, and no new
  op key is needed.
- The two-endpoint flow with nothing precreased is still refused
  `past_corner`. The bisector pair cannot reach the second layer's corner.
  That is unchanged here; precreasing the kite's lower creases, as the
  diagram does, is the way to fold it.

## Affected Areas

- `crates/oristudio-fold/src/compound/petal.rs`: the wrap reading and the
  module docs.
- `crates/oristudio-fold/tests/vertex/cases.rs`: `drawn_corner_squash`,
  moved from the squash test so both tests share it.
- `crates/oristudio-fold/tests/petal.rs`:
  - `wrapped_corner`, the squashed doubled corner with its kite's lower
    creases precreased through every layer.
  - The folder's crease pattern for it.
  - The regression test, in both mirror images and with H precreased or not.
  - `sheet_pattern` and `only_state_of`, shared with the squashed-corner
    test.

## Checklist

- [x] Reproduce on the owner's file (read-only, outside the repo): the kite's
      lower creases precreased, then Two endpoints, refuses `residual`.
- [x] Root cause: the wrapped paper read as both ends' second layer.
- [x] The wrap reading in `petal_flap`, with the module docs.
- [x] Synthetic fixture: on #762's tip the wrapped ply is not in the top
      layer and the fold is refused `residual`. With the fix it lands the
      folder's crease pattern as its one flat state, in both mirror images,
      with H precreased or not.
- [x] Owner's case: lands as a bird-base-like diamond, the wrapped ply still
      wrapped inside the petal (the diagram's next step unwraps it).
- [x] Replay every local Fold file on #762's engine and the fix's: no node
      changes (695 files, 703 sequences, 15,541 steps: identical status and
      fingerprint at every step). Positive control: the owner's file with
      the petal fold appended is refused `residual` on #762's engine and
      lands on the fix's.
- [x] Rust fmt; clippy and tests on the fold crates; the vertex and compound
      oracles; fold wasm rebuilt; web petal and squash tests.
