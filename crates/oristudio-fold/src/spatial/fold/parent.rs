//! What a 3D fold reads of the state it starts from, whichever type it is
//! (plan, "Bridge, wire, fingerprints": a flat parent converts, then folds in
//! 3D; a 3D parent folds in 3D).
//!
//! A flat parent is read in 3D as the return to flat would read it back:
//! its parts with no open crease, its order as sides and its root's
//! isometry as the root's pose ([`SpatialParts::from_state`]), every face
//! posed by the exact embedding of its isometry, and one plane, the table,
//! whose layers are the flat state's own. Nothing is derived again, so on a
//! flat parent the flat fold code sees exactly what it sees in a flat fold.
//! It is not judged by Edit's gate: it is a valid flat state, and every 3D
//! state the fold makes from it is (D0).

use std::borrow::Cow;

use crate::state::{State, Topology};

use super::super::plane::PlaneView;
use super::super::pose::{PlaneFrame, Pose};
use super::super::{SpatialParts, SpatialState};

/// A 3D fold's parent (see the module docs).
#[derive(Debug)]
pub(super) struct Parent<'a> {
    /// Its parts: a 3D state's, or a flat state's read in 3D.
    pub(super) parts: Cow<'a, SpatialParts>,
    pub(super) topology: &'a Topology,
    /// Per face position: its pose, sheet to model frame.
    pub(super) poses: Cow<'a, [Pose]>,
    /// Per face position: its plane.
    pub(super) plane_of: Cow<'a, [usize]>,
    /// A flat parent: its layers are its one plane's.
    pub(super) flat: Option<&'a State>,
    /// A 3D parent's planes, in the order `plane_of` names them; none for a
    /// flat parent.
    pub(super) planes: &'a [PlaneView],
}

impl<'a> Parent<'a> {
    pub(super) fn flat(state: &'a State) -> Parent<'a> {
        let poses: Vec<Pose> = state
            .geometry()
            .isometries
            .iter()
            .map(Pose::embed)
            .collect();
        Parent {
            plane_of: Cow::Owned(vec![0; poses.len()]),
            poses: Cow::Owned(poses),
            parts: Cow::Owned(SpatialParts::from_state(state)),
            topology: state.topology(),
            flat: Some(state),
            planes: &[],
        }
    }

    pub(super) fn spatial(state: &'a SpatialState) -> Parent<'a> {
        Parent {
            parts: Cow::Borrowed(state.parts()),
            topology: &state.derived.topology,
            poses: Cow::Borrowed(state.poses()),
            plane_of: Cow::Borrowed(state.plane_of()),
            flat: None,
            planes: state.planes(),
        }
    }

    /// The frame of plane `plane`: the table's for a flat parent.
    pub(super) fn frame(&self, plane: usize) -> Option<PlaneFrame> {
        match self.flat {
            Some(_) => (plane == 0).then_some(PlaneFrame::TABLE),
            None => self.planes.get(plane).map(PlaneView::frame),
        }
    }

    /// Whether the face at position `f` shows its front to its plane's up.
    pub(super) fn front_up(&self, f: usize) -> Option<bool> {
        match self.flat {
            Some(state) => state.geometry().isometries.get(f).map(|t| t.front_up()),
            None => self
                .planes
                .get(*self.plane_of.get(f)?)
                .and_then(|view| view.front_up(f)),
        }
    }
}
