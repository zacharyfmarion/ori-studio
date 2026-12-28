//! Flat again (plan, "A state with no open crease is flat", D5): parts with
//! no open crease become a flat `State` through `State::make`, and every
//! flat tool works on it again.
//!
//! The root is the paper that stayed still: a fold keeps a root among the
//! paper that stays (the flat engine's rule, `fold/apply.rs`). Whether it
//! lies on the table is asked as the 3D state asks it of its planes, by
//! Edit's bars ([`Table`]). When it does, its pose is laid on the table
//! (exactly as it is, for a root that never left it) and nothing moves. When
//! it lies off the table, the frame is re-based: the paper that stayed keeps
//! its place, its plane becomes the table, and the side of the face the step
//! names faces the viewer ([`Upward`], the op's `up`). The view is kept, so
//! that side faces +z, or −z when the step's view is turned over. Replay has
//! no camera, so the step records that side; there is no default.
//!
//! Import CP after a 3D state lands its root the same way (plan D6,
//! [`SpatialState::root_laid`]): the imported pattern replaces the model, the
//! root keeps its place, and its plane becomes the table, by this re-base.
//!
//! A flat state is seen face-on, so a 3D state turned in 3D (its tilt,
//! `implementation-plans/fold-3d-hold-still.md` §4) is first laid back to the
//! nearest face-on view ([`SpatialParts::face_on_view`]) wherever it lands
//! flat or has a pattern imported after it: the re-base then reads that
//! view's side, as it reads the view of a model never tilted. A model never
//! tilted is not laid back at all, so its landing is what it always was.

use oristudio_layer_order::LayerOrderBuilder;

use crate::isometry::Isometry;
use crate::numerics::TOL;
use crate::pattern::FaceId;
use crate::refusal::FoldRefusal;
use crate::state::{Geometry, State, sheet_checks};
use crate::view::View;

use super::plane::Table;
use super::pose::{Pose, cross, dot, norm, scale, unit};
use super::refusal::SpatialRefusal;
use super::{SpatialParts, SpatialState};

type Point = [f64; 2];

/// A side of a face: the one D5's `up` names to face the viewer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum UpSide {
    Front,
    Back,
}

/// For a flat result whose paper that stayed lies off the table: the side of
/// the face at sheet point `on` that faces the viewer once the frame is
/// re-based — the side that faced the camera when the step was made (D5).
/// The view is kept, so that side faces +z of the model frame, or −z when
/// the step's view is turned over (the viewer looks from −z).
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

/// [`SpatialParts::normalise`] for parts with no open crease, laid back to
/// their face-on view first. `up` is read only when the root lies off the
/// table.
pub(crate) fn to_flat(
    mut parts: SpatialParts,
    up: Option<Upward>,
) -> Result<Normalised, SpatialRefusal> {
    parts.lay_back();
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
    let (root_isometry, rebase) = landed_root(&parts, &geometry, up)?;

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

/// Where flat parts lie once normalised (D5): the root's isometry in the flat
/// result's frame, and the re-base, model frame to model frame, when its
/// paper lay off the table. `relative` is the flat geometry with the root at
/// the identity, which places the root's paper by the root's pose: on the
/// table within Edit's bars it is laid there, otherwise the frame is re-based
/// by `up`, which is then required. The return to flat ([`to_flat`]) and a 3D
/// fold's flat landing (`super::fold`) ask it the same way, each on parts
/// already laid back to their face-on view, whose side the re-base reads.
pub(crate) fn landed_root(
    parts: &SpatialParts,
    relative: &Geometry,
    up: Option<Upward>,
) -> Result<(Isometry, Option<Pose>), SpatialRefusal> {
    let table = Table::of(&parts.vertices);
    let on_table = table.holds(
        parts.root_pose.normal(),
        relative
            .vertex_images
            .iter()
            .map(|&p| parts.root_pose.apply2(p)),
    );
    if on_table {
        return Ok((laid(parts.root, &parts.root_pose)?, None));
    }
    let up = up.ok_or(SpatialRefusal::NeedsUp)?;
    let reference = parts
        .face_at(up.on)
        .and_then(|id| parts.face_position(id))
        .ok_or(SpatialRefusal::UpNotInFace { point: up.on })?;
    let (iso, rebase) = re_base(
        parts.root,
        &parts.root_pose,
        parts.view,
        &table,
        relative.isometries[reference].front_up(),
        up.side,
    )?;
    Ok((iso, Some(rebase)))
}

/// The root's isometry once its pose, on the table within Edit's bars, is
/// laid exactly on it: what is left of z is rounding.
fn laid(root: FaceId, pose: &Pose) -> Result<Isometry, SpatialRefusal> {
    pose.laid_on_table()
        .restrict()
        .filter(|iso| iso.is_rigid(TOL))
        .ok_or_else(|| FoldRefusal::RootNotRigid { face: root }.into())
}

/// D5's re-base: the rotation that brings the recorded side of a face lying
/// in the plane of the root (`root`, at `root_pose`) to face the viewer, the
/// least that does, then the lift that puts the root's plane on z = 0. The
/// face shows the root's side when `shows_root_front` (its front looks where
/// the root's does), and `side` names its side to bring up. The viewer looks
/// from +z, or from −z when the step's view (`view`, which the flat result
/// keeps) is turned over. Returns the root's isometry in the re-based frame
/// and the re-base itself.
///
/// Paper lying level by Edit's bar (`table`) is read as lying exactly level:
/// it is lifted, or turned over by the half-turn about x when the recorded
/// side faces away from the viewer, so the turn never comes from rounding in
/// its normal.
fn re_base(
    root: FaceId,
    root_pose: &Pose,
    view: View,
    table: &Table,
    shows_root_front: bool,
    side: UpSide,
) -> Result<(Isometry, Pose), SpatialRefusal> {
    let turned = if shows_root_front { 1.0 } else { -1.0 };
    let front = root_pose.rotate([0.0, 0.0, turned]);
    let recorded = match side {
        UpSide::Front => front,
        UpSide::Back => scale(front, -1.0),
    };
    // What must come to +z: the recorded side's normal, or, with the view
    // turned over, its opposite, so the recorded side comes to −z.
    let target = if view.flipped {
        scale(recorded, -1.0)
    } else {
        recorded
    };
    let rotation = if table.level(target) {
        if target[2] > 0.0 {
            Pose::IDENTITY
        } else {
            Pose::about_line([0.0; 3], [1.0, 0.0, 0.0], -1.0, 0.0)
        }
    } else {
        let z = [0.0, 0.0, 1.0];
        let axis = cross(target, z);
        // Not level, so not along z: the axis is zero only for a normal that
        // is not finite.
        let (sin, cos) = (norm(axis), dot(target, z));
        let axis = unit(axis).ok_or(FoldRefusal::RootNotRigid { face: root })?;
        Pose::about_line([0.0; 3], axis, cos, sin)
    };
    let turned_root = rotation.compose(root_pose);
    let lift = Pose {
        t: [0.0, 0.0, -turned_root.t[2]],
        ..Pose::IDENTITY
    };
    let rebase = lift.compose(&rotation);
    let iso = laid(root, &rebase.compose(root_pose))?;
    Ok((iso, rebase))
}

impl SpatialState {
    /// Where the root lies once the model it carries lies flat in the root's
    /// plane: Import CP after this state (plan D6), whose pattern replaces the
    /// model while the root keeps its place and its plane becomes the table
    /// (D5). When the root lies on the table — its plane is the state's
    /// table plane, by Edit's bars ([`SpatialState::table`]) — its pose is
    /// laid exactly on it and `up` is not read. Otherwise the frame is
    /// re-based as the return to flat re-bases it: the side of the root face
    /// that `up` names comes to face the viewer, +z, or −z when the view —
    /// the state's face-on view, which the import keeps
    /// ([`SpatialParts::face_on_view`]) — is turned over; with no `up` it is
    /// refused ([`SpatialRefusal::NeedsUp`]).
    ///
    /// Returns the root's isometry in the landed frame and the re-base, model
    /// frame to model frame, when there was one.
    pub(crate) fn root_laid(
        &self,
        up: Option<UpSide>,
    ) -> Result<(Isometry, Option<Pose>), SpatialRefusal> {
        let parts = self.parts();
        let root = self
            .face_position(parts.root)
            .ok_or(FoldRefusal::UnknownRoot { face: parts.root })?;
        let table = self.table();
        if table.is_some() && table == self.plane_of().get(root).copied() {
            return Ok((laid(parts.root, &parts.root_pose)?, None));
        }
        let side = up.ok_or(SpatialRefusal::NeedsUp)?;
        let table = Table::of(&parts.vertices);
        // The side `up` names is the root's own.
        let view = parts.face_on_view();
        let (iso, rebase) = re_base(parts.root, &parts.root_pose, view, &table, true, side)?;
        Ok((iso, Some(rebase)))
    }
}
