//! **Spike only — reference, never merged.** Phase 0, part 1 of
//! `implementation-plans/fold-3d-folds.md`: the 3D state and the 3D fold,
//! judged by Edit's 3D gate.
//!
//! - [`SpatialParts`] / [`SpatialState`]: a crease pattern with a fold angle
//!   on every crease (`open`, in Edit's 1e-7° unit), a layer order as sides
//!   for coplanar overlapping pairs, a root and its pose; admitted through
//!   Edit's `admit_with` with `Fold3dTolerances::DEFAULT`, its planes and
//!   census, and the plan's validity steps 1–7 (`state.rs`).
//! - [`Fold3d`]: a Valley or Mountain fold in the plane of a reference face,
//!   by a turn (`fold.rs`), on the flat engine's own snapping and closure,
//!   copied onto a plane view (`line.rs`, `closure.rs`, `plane.rs`).
//! - A result with no open crease is a flat `State`, through `State::make`.
//!
//! Flat code it needs is copied, not refactored: the flat engine and its
//! campaign digests are untouched. Its ignored tests are
//! `tests/spike3d.rs`, run with
//! `cargo test -p oristudio-fold --features spike3d --release --test spike3d -- --ignored --nocapture`.

pub mod angle;
pub mod closure;
pub mod edit;
pub mod fold;
pub mod geom;
pub mod line;
pub mod parts;
pub mod plane;
pub mod refusal;
pub mod state;

pub use fold::{Fold3d, Landed3d, Made, Report3d, UpSide};
pub use geom::{PlaneFrame, Pose, Vec3};
pub use parts::{SideOrder, SpatialParts};
pub use refusal::Refusal3d;
pub use state::{FlatJudgement, SpatialState, judge_flat};
