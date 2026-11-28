//! What a 3D state stores (plan, "State model", `SpatialParts`).

use std::collections::BTreeMap;

use oristudio_layer_order::LayerOrder;

use crate::crease_marks::CreaseMark;
use crate::isometry::Isometry;
use crate::pattern::{Crease, EdgeId, Face, FaceId};
use crate::sheet::Sheet;
use crate::state::StateParts;
use crate::view::View;

use super::geom::Pose;

type Point = [f64; 2];

/// The layer order as sides, for coplanar overlapping pairs only: keyed by
/// `(lo, hi)` with `lo < hi`, the value is whether `lo` lies on `hi`'s front
/// side (fs1's sign). Turning paper never changes a side.
pub type SideOrder = BTreeMap<(FaceId, FaceId), bool>;

/// Whether `f` lies on `g`'s front side, from the stored pair; `same_facing`
/// says whether the two faces' fronts look the same way (the relation is
/// symmetric for faces facing each other, antisymmetric for faces facing the
/// same way).
pub fn side_of(order: &SideOrder, f: FaceId, g: FaceId, same_facing: bool) -> Option<bool> {
    if f < g {
        order.get(&(f, g)).copied()
    } else {
        order.get(&(g, f)).map(|&g_on_f_front| {
            if same_facing {
                !g_on_f_front
            } else {
                g_on_f_front
            }
        })
    }
}

/// Record that `f` lies on `g`'s front side (or not).
pub fn set_side(
    order: &mut SideOrder,
    f: FaceId,
    g: FaceId,
    f_on_g_front: bool,
    same_facing: bool,
) {
    if f < g {
        order.insert((f, g), f_on_g_front);
    } else {
        let g_on_f_front = if same_facing {
            !f_on_g_front
        } else {
            f_on_g_front
        };
        order.insert((g, f), g_on_f_front);
    }
}

#[derive(Clone, PartialEq)]
pub struct SpatialParts {
    pub sheet: Sheet,
    pub vertices: Vec<Point>,
    pub creases: Vec<Crease>,
    pub faces: Vec<Face>,
    pub marks: Vec<CreaseMark>,
    pub view: View,
    pub step: u32,
    /// The magnitude of every folded crease that is not at 180°, in 1e-7°
    /// units, `0 < m < 1.8e9`; its sign is its letter's.
    pub open: BTreeMap<EdgeId, u32>,
    pub order: SideOrder,
    pub root: FaceId,
    /// The root face's rigid motion, sheet to model frame.
    pub root_pose: Pose,
}

impl std::fmt::Debug for SpatialParts {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let mut s = f.debug_struct("SpatialParts");
        s.field("sheet", &self.sheet)
            .field("vertices", &self.vertices)
            .field("creases", &self.creases)
            .field("faces", &self.faces)
            .field("open", &self.open)
            .field("order", &self.order)
            .field("root", &self.root)
            .field("root_pose", &self.root_pose)
            .field("view", &self.view)
            .field("step", &self.step);
        if !self.marks.is_empty() {
            s.field("marks", &self.marks);
        }
        s.finish()
    }
}

impl SpatialParts {
    /// The parts as flat `StateParts` for the code that reads only the
    /// sheet, vertices, creases, faces and marks (scoring, the topology, the
    /// sheet checks): the isometry and order given are placeholders unless
    /// the caller means them.
    pub(crate) fn as_flat(&self, root_isometry: Isometry, order: LayerOrder) -> StateParts {
        StateParts {
            sheet: self.sheet.clone(),
            vertices: self.vertices.clone(),
            creases: self.creases.clone(),
            faces: self.faces.clone(),
            root: self.root,
            root_isometry,
            order,
            view: self.view,
            step: self.step,
            marks: self.marks.clone(),
        }
    }

    pub fn face_position(&self, id: FaceId) -> Option<usize> {
        self.faces.binary_search_by_key(&id, |f| f.id).ok()
    }

    pub fn crease_position(&self, id: EdgeId) -> Option<usize> {
        self.creases.binary_search_by_key(&id, |c| c.id).ok()
    }

    /// The face's sheet polygon.
    pub fn sheet_polygon(&self, f: usize) -> Vec<Point> {
        self.faces[f]
            .ring
            .iter()
            .map(|v| self.vertices[v.index()])
            .collect()
    }
}
