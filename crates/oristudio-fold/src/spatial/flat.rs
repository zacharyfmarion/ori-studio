//! Flat again (plan, "A state with no open crease is flat", D5): parts with
//! no open crease become a flat `State` through `State::make`, and every
//! flat tool works on it again.
//!
//! The root is the paper that stayed still: a fold keeps a root among the
//! paper that stays (the flat engine's rule, `fold/apply.rs`). When it lies
//! on the table, its pose restricts to its isometry exactly and nothing
//! moves. When it lies off the table, the frame is re-based: the paper that
//! stayed keeps its place, its plane becomes the table, and the side of the
//! face the step names faces up ([`Upward`], the op's `up`). Replay has no
//! camera, so the step records that side; there is no default.

use oristudio_layer_order::LayerOrderBuilder;

use crate::isometry::Isometry;
use crate::numerics::TOL;
use crate::refusal::FoldRefusal;
use crate::state::{Geometry, State, sheet_checks};

use super::pose::{Pose, cross, dot, norm, scale, unit};
use super::refusal::SpatialRefusal;
use super::{SpatialParts, SpatialState};

type Point = [f64; 2];

/// Which side of a face faces up (D5's `up`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum UpSide {
    Front,
    Back,
}

/// For a flat result whose paper that stayed lies off the table: the side of
/// the face at sheet point `on` that faces up once the frame is re-based —
/// the side that faced the camera when the step was made (D5).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Upward {
    pub on: Point,
    pub side: UpSide,
}

/// A state after normalisation.
#[derive(Debug, Clone)]
pub enum Normalised {
    /// No crease is open: a flat state, and the re-base that brought its
    /// paper to the table when it lay off it, model frame to model frame (a
    /// camera follows it, so the picture does not move).
    Flat { state: State, rebase: Option<Pose> },
    /// A crease is open.
    Spatial(SpatialState),
}

/// [`SpatialParts::normalise`] for parts with no open crease. `up` is read
/// only when the root lies off the table.
pub(crate) fn to_flat(
    mut parts: SpatialParts,
    up: Option<Upward>,
) -> Result<Normalised, SpatialRefusal> {
    parts.faces.sort_by_key(|f| f.id);
    parts.creases.sort_by_key(|c| c.id);
    if parts.root_pose.rigidity_error() > TOL || !parts.root_pose.is_proper() {
        return Err(FoldRefusal::RootNotRigid { face: parts.root }.into());
    }
    // The flat geometry with the root at the identity: every face relative
    // to the root, which the root's pose then places.
    let relative = parts.as_flat(Isometry::IDENTITY);
    let (topology, root) = sheet_checks(&relative)?;
    let geometry = Geometry::derive(&relative, &topology, root, TOL)?;
    let (root_isometry, rebase) = match parts.root_pose.restrict() {
        Some(iso) => (iso, None),
        None => {
            let up = up.ok_or(SpatialRefusal::NeedsUp)?;
            let (iso, rebase) = re_base(&parts, &geometry, up)?;
            (iso, Some(rebase))
        }
    };

    // The sides read as `above` in the landed frame, where a face shows its
    // front iff its turn relative to the root and the root's agree.
    let position = |face| {
        parts
            .face_position(face)
            .ok_or(SpatialRefusal::OrderUnknownFace { face })
    };
    let mut order = LayerOrderBuilder::with_capacity(parts.order.len());
    for (pair, lo_on_hi_front) in parts.order.pairs() {
        position(pair.lo())?;
        let hi = position(pair.hi())?;
        let hi_up = root_isometry.front_up() == geometry.isometries[hi].front_up();
        let (upper, lower) = if lo_on_hi_front == hi_up {
            (pair.lo(), pair.hi())
        } else {
            (pair.hi(), pair.lo())
        };
        // Two distinct faces, each pair once: the builder cannot refuse.
        let _ = order.set_above(upper, lower);
    }
    let mut flat = parts.as_flat(root_isometry);
    flat.order = order.build();
    let state = State::make(flat)?;
    Ok(Normalised::Flat { state, rebase })
}

/// D5's re-base: the rotation that brings the `up` side of the face at
/// `up.on` to face +z, the least that does, then the lift that puts the
/// root's plane on z = 0. Returns the root's isometry in the re-based frame
/// and the re-base itself. `geometry` is the flat geometry relative to the
/// root.
fn re_base(
    parts: &SpatialParts,
    geometry: &Geometry,
    up: Upward,
) -> Result<(Isometry, Pose), SpatialRefusal> {
    let reference = parts
        .face_at(up.on)
        .and_then(|id| parts.face_position(id))
        .ok_or(SpatialRefusal::UpNotInFace { point: up.on })?;
    let turned = if geometry.isometries[reference].front_up() {
        1.0
    } else {
        -1.0
    };
    let normal = parts.root_pose.rotate([0.0, 0.0, turned]);
    let target = match up.side {
        UpSide::Front => normal,
        UpSide::Back => scale(normal, -1.0),
    };
    let z = [0.0, 0.0, 1.0];
    let axis = cross(target, z);
    let (sin, cos) = (norm(axis), dot(target, z));
    let rotation = match unit(axis) {
        Some(axis) => Pose::about_line([0.0; 3], axis, cos, sin),
        None if cos > 0.0 => Pose::IDENTITY,
        None => Pose::about_line([0.0; 3], [1.0, 0.0, 0.0], -1.0, 0.0),
    };
    let turned_root = rotation.compose(&parts.root_pose);
    let lift = Pose {
        t: [0.0, 0.0, -turned_root.t[2]],
        ..Pose::IDENTITY
    };
    let rebase = lift.compose(&rotation);
    let mut on_table = rebase.compose(&parts.root_pose);
    // Exactly on the table: what is left of z is rounding.
    on_table.r[0][2] = 0.0;
    on_table.r[1][2] = 0.0;
    on_table.r[2][0] = 0.0;
    on_table.r[2][1] = 0.0;
    on_table.r[2][2] = on_table.r[2][2].signum();
    on_table.t[2] = 0.0;
    let iso = on_table
        .restrict()
        .filter(|iso| iso.is_rigid(TOL))
        .ok_or(FoldRefusal::RootNotRigid { face: parts.root })?;
    Ok((iso, rebase))
}
