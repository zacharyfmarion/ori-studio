//! **Spike only — reference, never merged.** Phase 0 of
//! `implementation-plans/fold-3d-folds.md`: the 3D state and the 3D fold,
//! judged by Edit's 3D gate, and by a thick-layer oracle that is not Edit.
//!
//! - [`SpatialParts`] / [`SpatialState`]: a crease pattern with a fold angle
//!   on every crease (`open`, in Edit's 1e-7° unit), a layer order as sides
//!   for coplanar overlapping pairs, a root and its pose; admitted through
//!   Edit's `admit_with` with `Fold3dTolerances::DEFAULT`, its planes and
//!   census, and the plan's validity steps 1–8 (`state.rs`), with one step
//!   the plan does not list: Edit's forward constraints (the wall rule),
//!   which Edit's chord check never reads (`contact.rs`).
//! - [`Fold3d`]: a Valley or Mountain fold in the plane of a reference face,
//!   by a turn (`fold.rs`), on the flat engine's own snapping and closure,
//!   copied onto a plane view (`line.rs`, `closure.rs`, `plane.rs`);
//!   [`SpatialState::fold3d_unchecked`] stops it before the order checks,
//!   so the oracle can judge what the spike refuses.
//! - A result with no open crease is a flat `State`, through `State::make`.
//! - `thick.rs`: exit criterion 4's thick-layer oracle, which reads only the
//!   crease pattern, the stored sides and the poses: stacks per plane, chords
//!   about every line (bends, steps, hinges and the faces a line runs
//!   through), and faces of two planes as zero-thickness paper.
//! - `edit.rs`'s `edit_rules`: Fold's order held to every rule Edit's own
//!   layer-order search holds a solution to, for the states that search
//!   gives up on.
//!
//! Flat code it needs is copied, not refactored: the flat engine and its
//! campaign digests are untouched. Its ignored tests are
//! `tests/spike3d.rs`, run with
//! `cargo test -p oristudio-fold --features spike3d --release --test spike3d -- --ignored --nocapture`.

pub mod angle;
pub mod closure;
pub mod contact;
pub mod edit;
pub mod fold;
pub mod geom;
pub mod line;
pub mod parts;
pub mod plane;
pub mod refusal;
pub mod state;
pub mod thick;

pub use fold::{Fold3d, Landed3d, Made, Report3d, Unchecked, UpSide};
pub use geom::{PlaneFrame, Pose, Vec3};
pub use parts::{SideOrder, SpatialParts};
pub use refusal::Refusal3d;
pub use state::{FlatJudgement, SpatialState, judge_flat};
