//! Return to a known material pose while retaining physical crease history.
//! The target is validated; it supplies transforms and order, never face IDs
//! to copy into the new graph. Every result passes the full state gate.
//!
//! Return reads only the creases, faces and marks of the current and history
//! states, which a 3D state shares with a flat one, and the target's pose
//! (`implementation-plans/fold-3d-folds.md`, "Unfold to step and Import CP on
//! 3D states", D6). So with the `kernel` feature any of them may be 3D
//! ([`StateRef`], and `restore`, which only that feature builds):
//!
//! - a flat target lands as it always has ([`restore_pose`]);
//! - a 3D target lands through the 3D state's constructor
//!   (`crate::spatial`): a crease along one of its folded creases at that
//!   crease's angle, every newer crease at 0°, its order carried onto the
//!   refined faces of each plane, then Edit's gate.

use oristudio_geometry::convex;
use oristudio_layer_order::LayerOrder;
use serde::Serialize;
use thiserror::Error;

use crate::crease_marks::CreaseMark;
use crate::import::arrangement::{self, Kind, Placed};
use crate::numerics::TOL;
use crate::sheet::Sheet;
#[cfg(feature = "kernel")]
use crate::spatial::{Admitted, Normalised, SideOrder, SpatialParts, SpatialRefusal, SpatialState};
use crate::{Crease, CreaseKind, EdgeId, Face, FaceId, Letter, State, StateParts, VertexId};

type Point = [f64; 2];
const MAX_SEGMENTS: usize = 4096;
const MAX_FACES: usize = 4096;

#[derive(Debug, Error)]
pub enum ReturnRefusal {
    #[error("the return history and target must use the same sheet")]
    SheetMismatch,
    #[error("the material refinement exceeds the return work limit")]
    Limit,
    #[error("a refined face does not belong to exactly one target face")]
    Material,
    #[error("the target does not order overlapping material")]
    Order,
    #[error("the returned material does not match the target pose")]
    Pose,
    #[error(transparent)]
    Arrangement(#[from] crate::ImportRefusal),
    #[error(transparent)]
    State(#[from] crate::FoldRefusal),
    /// A return to a 3D target: the 3D state's gate refused what it lands.
    #[cfg(feature = "kernel")]
    #[error(transparent)]
    Spatial(#[from] SpatialRefusal),
}

impl ReturnRefusal {
    pub fn code(&self) -> &'static str {
        match self {
            Self::SheetMismatch => "return_sheet_mismatch",
            Self::Limit => "return_limit",
            Self::Material => "return_material",
            Self::Order => "return_order",
            Self::Pose => "return_pose",
            Self::Arrangement(_) => "return_arrangement",
            Self::State(_) => "return_invalid_state",
            #[cfg(feature = "kernel")]
            Self::Spatial(_) => "return_invalid_state",
        }
    }
}

#[derive(Debug, Serialize)]
pub struct ReturnReport {
    /// Output faces and their target material regions, for this result only.
    pub material: Vec<(FaceId, FaceId)>,
    pub retained_creases: usize,
    pub retained_marks: usize,
}

#[derive(Debug)]
pub struct Returned {
    pub state: State,
    pub report: ReturnReport,
}

/// What [`restore`] lands: the state, normalised, and its report. A flat
/// target's state is flat; a 3D target's is 3D, unless the target has no
/// open crease (a flat state read in 3D, which a sequence never holds).
#[cfg(feature = "kernel")]
#[derive(Debug)]
pub struct Restored {
    /// The landed state, [`Normalised::Spatial`] or [`Normalised::Flat`]. A
    /// flat one is never re-based: a 3D target that lands flat is normalised
    /// with no `up`, so one whose root lies off the table is refused.
    pub state: Normalised,
    /// Each landed face's target material and what the history retained, as
    /// a flat return reports them.
    pub report: ReturnReport,
}

/// A state a return reads: the current state, a history state or the
/// target, flat or 3D. Of the current and history states only the crease
/// pattern is read (the sheet, vertices, creases, faces and marks, and the
/// current state's step); of the target, its pose as well.
#[derive(Debug, Clone, Copy)]
pub enum StateRef<'a> {
    /// A flat state.
    Flat(&'a State),
    /// A 3D state (`crate::spatial`).
    #[cfg(feature = "kernel")]
    Spatial(&'a SpatialState),
}

impl<'a> From<&'a State> for StateRef<'a> {
    fn from(state: &'a State) -> StateRef<'a> {
        StateRef::Flat(state)
    }
}

#[cfg(feature = "kernel")]
impl<'a> From<&'a SpatialState> for StateRef<'a> {
    fn from(state: &'a SpatialState) -> StateRef<'a> {
        StateRef::Spatial(state)
    }
}

impl<'a> StateRef<'a> {
    /// The sheet.
    pub fn sheet(self) -> &'a Sheet {
        match self {
            StateRef::Flat(state) => state.sheet(),
            #[cfg(feature = "kernel")]
            StateRef::Spatial(state) => &state.parts().sheet,
        }
    }

    /// The crease pattern's vertices, in sheet coordinates, by id.
    pub fn vertices(self) -> &'a [Point] {
        match self {
            StateRef::Flat(state) => state.vertices(),
            #[cfg(feature = "kernel")]
            StateRef::Spatial(state) => &state.parts().vertices,
        }
    }

    /// The creases, in id order.
    pub fn creases(self) -> &'a [Crease] {
        match self {
            StateRef::Flat(state) => state.creases(),
            #[cfg(feature = "kernel")]
            StateRef::Spatial(state) => &state.parts().creases,
        }
    }

    /// The faces, in id order.
    pub fn faces(self) -> &'a [Face] {
        match self {
            StateRef::Flat(state) => state.faces(),
            #[cfg(feature = "kernel")]
            StateRef::Spatial(state) => &state.parts().faces,
        }
    }

    /// The crease marks (`crate::crease_marks`).
    pub fn crease_marks(self) -> &'a [CreaseMark] {
        match self {
            StateRef::Flat(state) => state.crease_marks(),
            #[cfg(feature = "kernel")]
            StateRef::Spatial(state) => &state.parts().marks,
        }
    }

    /// How many steps led here.
    pub fn step(self) -> u32 {
        match self {
            StateRef::Flat(state) => state.step(),
            #[cfg(feature = "kernel")]
            StateRef::Spatial(state) => state.parts().step,
        }
    }

    /// The crease whose sheet segment passes through `p`, as
    /// `State::crease_at` finds one.
    pub fn crease_at(self, p: Point) -> Option<&'a Crease> {
        crate::state::crease_through(self.vertices(), self.creases(), p)
    }
}

#[derive(Clone)]
struct Segment {
    ends: [Point; 2],
    kind: CreaseKind,
    made_at: u32,
    revision: usize,
}

/// History is chronological, on one sheet: the states from the target, or from
/// the last CP replacement (Import CP) when that is later, through current.
/// Never a state before that replacement: it replaced the model, so its
/// creases are no longer on the paper, and passing them brings them back.
/// Current and target are always included; a target from before the
/// replacement supplies its own creases, which its pose is made of. No
/// document/worker identity enters this API.
pub fn restore_pose(
    current: &State,
    target: &State,
    history: &[&State],
) -> Result<Returned, ReturnRefusal> {
    let material = material(
        current.into(),
        target.into(),
        history.iter().map(|&state| StateRef::Flat(state)),
    )?;
    land_flat(material, current.sheet(), target)
}

/// [`restore_pose`] for states that may be 3D (plan D6), on the same
/// history. The current and history states are read for their creases,
/// faces and marks alone, as a flat state's are.
///
/// - A flat target lands exactly as [`restore_pose`] lands it.
/// - A 3D target lands through the 3D state's constructor. A crease along
///   one of the target's folded creases takes that crease's letter and
///   angle; every other crease is flat (0°), remembering its latest letter,
///   as a flat return leaves it. The root is the first refined face of the
///   target's root, at the target root's pose, so the paper that stayed
///   still keeps its place. Every face must lie where the target has its
///   material (`return_pose`), and the target's order must hold a side for
///   every two refined faces that overlap in one plane (`return_order`),
///   which the refined faces keep, since a side belongs to the paper. Then
///   the 3D state's validity, Edit's gate among it.
///
/// A 3D target with no open crease lands flat, normalised with no `up`:
/// refused when its root lies off the table.
#[cfg(feature = "kernel")]
pub fn restore<'a>(
    current: StateRef<'a>,
    target: StateRef<'a>,
    history: &[StateRef<'a>],
) -> Result<Restored, ReturnRefusal> {
    let material = material(current, target, history.iter().copied())?;
    match target {
        StateRef::Flat(target) => {
            let Returned { state, report } = land_flat(material, current.sheet(), target)?;
            Ok(Restored {
                state: Normalised::Flat {
                    state,
                    rebase: None,
                },
                report,
            })
        }
        StateRef::Spatial(target) => land_spatial(material, current.sheet(), target),
    }
}

/// What a return lands before it is posed: every crease the history
/// remembers, refined into one crease pattern.
struct Material {
    vertices: Vec<Point>,
    faces: Vec<Face>,
    creases: Vec<Crease>,
    /// Per crease: the target's folded crease it lies along, whose letter
    /// and angle it takes; none for every other crease. Read by a 3D
    /// target's landing alone: a flat target's angle is its letter's.
    #[cfg(feature = "kernel")]
    folded_by: Vec<Option<EdgeId>>,
    marks: Vec<CreaseMark>,
    /// Per face: the target face its material belongs to.
    owners: Vec<FaceId>,
    step: u32,
}

impl Material {
    fn report(&self) -> ReturnReport {
        ReturnReport {
            material: self
                .faces
                .iter()
                .zip(&self.owners)
                .map(|(f, &o)| (f.id, o))
                .collect(),
            retained_creases: self
                .creases
                .iter()
                .filter(|c| c.kind != CreaseKind::Border)
                .count(),
            retained_marks: self.marks.len(),
        }
    }
}

/// The refined crease pattern of `target`, `history` and `current` (see
/// [`restore_pose`]), with each face's parent in `current` and its owner in
/// `target`.
fn material<'a>(
    current: StateRef<'a>,
    target: StateRef<'a>,
    history: impl IntoIterator<Item = StateRef<'a>>,
) -> Result<Material, ReturnRefusal> {
    let mut segments: Vec<Segment> = Vec::new();
    let mut marks = Vec::new();
    let mut revision = 0;
    // Target first ensures it is included for standalone callers; history
    // and current then supply the most recent remembered crease directions.
    for state in std::iter::once(target).chain(history).chain([current]) {
        if state.sheet() != current.sheet() {
            return Err(ReturnRefusal::SheetMismatch);
        }
        revision += 1;
        for c in state.creases() {
            let ends = c.vertices.map(|v| state.vertices()[v.0 as usize]);
            if let Some(old) = segments
                .iter_mut()
                .find(|s| s.ends == ends || s.ends == [ends[1], ends[0]])
            {
                old.kind = c.kind;
                old.revision = revision;
                old.made_at = old.made_at.min(c.made_at);
            } else {
                segments.push(Segment {
                    ends,
                    kind: c.kind,
                    made_at: c.made_at,
                    revision,
                });
                if segments.len() > MAX_SEGMENTS {
                    return Err(ReturnRefusal::Limit);
                }
            }
        }
        marks = crate::crease_marks::add(&marks, state.crease_marks().to_vec());
        if marks.len() > MAX_SEGMENTS {
            return Err(ReturnRefusal::Limit);
        }
    }
    // All historical segments are flat for topology construction. Their
    // actual letters are restored below after intersections are split.
    let placed: Vec<_> = segments
        .iter()
        .enumerate()
        .map(|(i, s)| Placed {
            ends: s.ends,
            kind: if s.kind == CreaseKind::Border {
                Kind::Border
            } else {
                Kind::Flat(Letter::Valley)
            },
            segment: i,
        })
        .collect();
    let graph = arrangement::refine(&placed, current.sheet())?;
    if graph.faces.len() > MAX_FACES {
        return Err(ReturnRefusal::Limit);
    }
    let owners = graph
        .faces
        .iter()
        .map(|ring| {
            let polygon: Vec<_> = ring.iter().map(|&v| graph.vertices[v]).collect();
            owner(target, &polygon)
        })
        .collect::<Result<Vec<_>, _>>()?;

    let next_face = current
        .faces()
        .iter()
        .map(|f| f.id.0)
        .max()
        .unwrap_or(0)
        .checked_add(1)
        .ok_or(ReturnRefusal::Limit)?;
    let next_edge = current
        .creases()
        .iter()
        .map(|c| c.id.0)
        .max()
        .unwrap_or(0)
        .checked_add(1)
        .ok_or(ReturnRefusal::Limit)?;
    let step = current.step().checked_add(1).ok_or(ReturnRefusal::Limit)?;
    // Keep existing vertex identities even when the arrangement reorders them.
    let mut vertices = current.vertices().to_vec();
    let vertex_ids: Vec<_> = graph
        .vertices
        .iter()
        .map(|&p| {
            let i = vertices
                .iter()
                .position(|&q| distance(p, q) <= TOL)
                .unwrap_or_else(|| {
                    vertices.push(p);
                    vertices.len() - 1
                });
            VertexId(i as u32)
        })
        .collect();
    let faces: Vec<_> = graph
        .faces
        .iter()
        .enumerate()
        .map(|(i, ring)| {
            let polygon: Vec<_> = ring.iter().map(|&v| graph.vertices[v]).collect();
            Ok(Face {
                id: FaceId(
                    next_face
                        .checked_add(i as u32)
                        .ok_or(ReturnRefusal::Limit)?,
                ),
                ring: ring.iter().map(|&v| vertex_ids[v]).collect(),
                parent: Some(owner(current, &polygon)?),
                born: step,
            })
        })
        .collect::<Result<_, ReturnRefusal>>()?;
    let mut creases = Vec::new();
    #[cfg(feature = "kernel")]
    let mut folded_by = Vec::new();
    for (i, e) in graph.edges.iter().enumerate() {
        let ends = e.ends.map(|v| graph.vertices[v]);
        let records: Vec<_> = segments.iter().filter(|s| covers(s.ends, ends)).collect();
        let record = records
            .iter()
            .max_by_key(|s| s.revision)
            .ok_or(ReturnRefusal::Material)?;
        // The target's crease along this one, when it is folded.
        let folded = target
            .creases()
            .iter()
            .find(|c| covers(c.vertices.map(|v| target.vertices()[v.0 as usize]), ends))
            .filter(|c| c.kind.is_folded());
        let kind = if e.kind == Kind::Border {
            CreaseKind::Border
        } else if let Some(c) = folded {
            c.kind
        } else {
            CreaseKind::Flat(record.kind.letter().ok_or(ReturnRefusal::Material)?)
        };
        creases.push(Crease {
            id: EdgeId(
                next_edge
                    .checked_add(i as u32)
                    .ok_or(ReturnRefusal::Limit)?,
            ),
            vertices: e.ends.map(|v| vertex_ids[v]),
            kind,
            made_at: records
                .iter()
                .map(|s| s.made_at)
                .min()
                .ok_or(ReturnRefusal::Material)?,
        });
        #[cfg(feature = "kernel")]
        folded_by.push(folded.filter(|_| kind != CreaseKind::Border).map(|c| c.id));
    }
    marks = crate::crease_marks::carry(&marks, &vertices, &creases);
    Ok(Material {
        vertices,
        faces,
        creases,
        #[cfg(feature = "kernel")]
        folded_by,
        marks,
        owners,
        step,
    })
}

/// The material posed as a flat target: every face at its owner's isometry,
/// every overlapping pair in its owners' order.
fn land_flat(material: Material, sheet: &Sheet, target: &State) -> Result<Returned, ReturnRefusal> {
    let transforms = material
        .owners
        .iter()
        .map(|&f| target.isometry(f).ok_or(ReturnRefusal::Material))
        .collect::<Result<Vec<_>, _>>()?;
    let report = material.report();
    let Material {
        vertices,
        faces,
        creases,
        marks,
        owners,
        step,
        ..
    } = material;
    let images: Vec<Vec<_>> = faces
        .iter()
        .zip(&transforms)
        .map(|(f, t)| {
            convex::normalize(
                &f.ring
                    .iter()
                    .map(|v| t.apply(vertices[v.0 as usize]))
                    .collect::<Vec<_>>(),
            )
        })
        .collect();
    let mut order = LayerOrder::new();
    for i in 0..faces.len() {
        for j in i + 1..faces.len() {
            if !convex::overlaps(&images[i], &images[j]) {
                continue;
            }
            let above = target
                .order()
                .above(owners[i], owners[j])
                .ok_or(ReturnRefusal::Order)?;
            let (a, b) = if above { (i, j) } else { (j, i) };
            order
                .set_above(faces[a].id, faces[b].id)
                .map_err(|_| ReturnRefusal::Order)?;
        }
    }
    let root = faces.first().ok_or(ReturnRefusal::Material)?.id;
    let root_isometry = *transforms.first().ok_or(ReturnRefusal::Material)?;
    let state = State::make(StateParts {
        sheet: sheet.clone(),
        vertices,
        faces,
        creases,
        root,
        root_isometry,
        order,
        view: target.view(),
        step,
        marks,
    })?;
    for (f, t) in state.faces().iter().zip(transforms) {
        let actual = state.isometry(f.id).ok_or(ReturnRefusal::Material)?;
        if actual.front_up() != t.front_up()
            || actual.distance_on(&t, f.ring.iter().map(|v| state.vertices()[v.0 as usize])) > TOL
        {
            return Err(ReturnRefusal::Pose);
        }
    }
    Ok(Returned { state, report })
}

/// The material posed as a 3D target (see [`restore`]), through the 3D
/// state's constructor in its two halves: placed by Edit and held to the
/// target's placement, then the target's order carried onto the refined
/// faces and the rest of the gate.
#[cfg(feature = "kernel")]
fn land_spatial(
    material: Material,
    sheet: &Sheet,
    target: &SpatialState,
) -> Result<Restored, ReturnRefusal> {
    let goal = target.parts();
    let report = material.report();
    let open = material
        .creases
        .iter()
        .zip(&material.folded_by)
        .filter_map(|(crease, by)| Some((crease.id, *goal.open.get(by.as_ref()?)?)))
        .collect();
    let root = material
        .faces
        .iter()
        .zip(&material.owners)
        .find(|&(_, &owner)| owner == goal.root)
        .map(|(face, _)| face.id)
        .ok_or(ReturnRefusal::Material)?;
    let Material {
        vertices,
        faces,
        creases,
        marks,
        step,
        ..
    } = material;
    let admitted = Admitted::new(SpatialParts {
        sheet: sheet.clone(),
        vertices,
        creases,
        faces,
        marks,
        // The goal's camera, as the goal's view is the flat return's: its
        // tilt with it.
        view: goal.view,
        tilt: goal.tilt,
        step,
        open,
        order: SideOrder::new(),
        root,
        root_pose: goal.root_pose,
    })?;

    // The faces are in id order, as the report lists them.
    let parts = admitted.parts();
    let owner_of = |id: FaceId| {
        report
            .material
            .binary_search_by_key(&id, |&(face, _)| face)
            .ok()
            .map(|k| report.material[k].1)
    };
    // Every face where the target has its material: a rigid motion is fixed
    // by three points not on one line, so agreeing on a face's ring is
    // agreeing on its pose.
    for (f, (face, pose)) in parts.faces.iter().zip(admitted.poses()).enumerate() {
        let owner = owner_of(face.id).ok_or(ReturnRefusal::Material)?;
        let expected = target.pose(owner).ok_or(ReturnRefusal::Material)?;
        let ring = parts.sheet_polygon(f).ok_or(ReturnRefusal::Material)?;
        if pose.distance_on(&expected, ring) > TOL {
            return Err(ReturnRefusal::Pose);
        }
    }

    // The target's sides, on the pairs each plane's own problem counts: a
    // refined face is part of its owner, and a side belongs to the paper.
    // Whether two faces' fronts look the same way is read in their plane.
    let facing = |id: FaceId| {
        let k = parts.face_position(id)?;
        let plane = admitted.planes().get(*admitted.plane_of().get(k)?)?;
        plane.front_up(k)
    };
    let mut order = SideOrder::new();
    for pair in admitted.pairs() {
        let (f, g) = (pair.lo(), pair.hi());
        let (Some(f_owner), Some(g_owner), Some(f_up), Some(g_up)) =
            (owner_of(f), owner_of(g), facing(f), facing(g))
        else {
            return Err(ReturnRefusal::Material);
        };
        let same_facing = f_up == g_up;
        let side = goal
            .order
            .side(f_owner, g_owner, same_facing)
            .ok_or(ReturnRefusal::Order)?;
        order.set(f, g, side, same_facing);
    }
    let state = admitted.with_order(order)?;
    let state = if state.is_flat() {
        state.into_parts().normalise(None)?
    } else {
        Normalised::Spatial(state)
    };
    Ok(Restored { state, report })
}

fn owner(state: StateRef<'_>, polygon: &[Point]) -> Result<FaceId, ReturnRefusal> {
    let center = convex::centroid(polygon).ok_or(ReturnRefusal::Material)?;
    let mut found = None;
    for f in state.faces() {
        let p: Vec<_> = f
            .ring
            .iter()
            .map(|v| state.vertices()[v.0 as usize])
            .collect();
        if convex::contains_point(&p, center, 0.0)
            && polygon.iter().all(|&x| convex::contains_point(&p, x, -TOL))
        {
            if found.is_some() {
                return Err(ReturnRefusal::Material);
            }
            found = Some(f.id);
        }
    }
    found.ok_or(ReturnRefusal::Material)
}

fn covers([a, b]: [Point; 2], ends: [Point; 2]) -> bool {
    let length = distance(a, b);
    if length <= TOL {
        return false;
    }
    ends.iter().all(|p| {
        let x = p[0] - a[0];
        let y = p[1] - a[1];
        let dx = b[0] - a[0];
        let dy = b[1] - a[1];
        ((dx * y - dy * x) / length).abs() <= TOL
            && (x * dx + y * dy) / length >= -TOL
            && (x * dx + y * dy) / length <= length + TOL
    })
}

fn distance(a: Point, b: Point) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}
