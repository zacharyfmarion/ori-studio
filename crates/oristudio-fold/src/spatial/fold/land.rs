//! Landing a 3D fold (plan, "Landing and ordering"; D3, D5).
//!
//! 1. **Split** Π's moving faces that cross ℓ, through the one scoring step
//!    every fold shares (`crate::fold::score`) ([`Split`]).
//! 2. **Hinges.** Every crease from a mover to a stayer lies on ℓ; any other
//!    would be a tear (`degenerate_split`, as the flat landing says). Its
//!    signed angle goes from `ρ` to `ρ′ = ρ + s·θ` in integer units, `s` the
//!    sign of the turn about the crease as its moving face's ring runs along
//!    it, which is how Edit measures a crease (`edit.rs`); a new crease
//!    starts at 0. `|ρ′| > 180°` is refused ([`SpatialRefusal::FoldsPastFlat`],
//!    or where the motion meets paper at that limit, [`Split::stop_at_limit`]),
//!    within Edit's flat snap of 180° is a full fold, and 0 is `Flat`,
//!    keeping its letter. The turn is the same for every layer, so new
//!    creases end at θ and bends at 180° − θ (D3). So each way about ℓ the
//!    hinges allow a turn of at most the least `180° ∓ s·ρ` of them
//!    ([`Split::room`]): a half turn for a new fold, `180° − ρ` one way and
//!    `180° + ρ` the other for a crease standing at `ρ`. The motion check
//!    (`super::sweep`) runs between this step and the next, over that whole
//!    room, on the split's faces as they lie before the turn.
//! 3. **Prediction.** Each face's pose is predicted, the turn after its
//!    parent pose for a mover and its parent pose otherwise, and the
//!    re-derived placement is held to it within the tolerance: a sign slip
//!    cannot survive.
//! 4. **Order.** A pair of faces that move alike keeps its side where its
//!    pieces still overlap (a side belongs to the paper, so nothing
//!    reverses). Each new coplanar overlapping pair of a mover and a stayer
//!    is ordered by the side the mover arrives from, against its velocity at
//!    the end of the turn, through the flat code's placement and sliver
//!    guard on the plane it lands in (`crate::fold::apply::Arrival`). A
//!    mover in a plane through ℓ arrives face on; one that slid across the
//!    stayer in their plane (perpendicular to ℓ) lies in the order its sheet
//!    had of the stayer's at the start (`super::sheets`); any other whose
//!    arrival side changes over the overlap, or that arrives edge on, is
//!    refused ([`SpatialRefusal::EdgeOnContact`]).
//!    Paper landing flat across the hinge of paper standing up from that
//!    plane toward it is refused ([`SpatialRefusal::StandingPaperPierces`]).
//!    A tuck, which needs every mover to land flat in Π, takes the flat
//!    code's tuck branch on Π.
//! 5. **The state.** With a crease left open: Edit's gate and validity 1–8b
//!    ([`Admitted`]). With none: a flat `State` through its own gate, the
//!    paper that stayed keeping its place, re-based by `up` when it lies off
//!    the table (D5).
//!
//! At a full turn from a flat parent this is the flat kernel's landing
//! (`crate::fold::apply`) step for step: the same split, each hinge on ℓ
//! toggled as the flat kernel toggles it, the same order (arriving from above
//! is "valley lands on top") and the same gate.
//!
//! A full fold's letter is the order's, so a tuck can land the other letter's
//! state: its hinges then ended turned the other way about ℓ, and the landing
//! says so ([`Landed::swept`]), for the motion check to sweep that way
//! (plan, "A full fold's letter comes from the order").

use std::collections::{BTreeMap, BTreeSet};

use oristudio_geometry::convex;
use oristudio_layer_order::{FacePair, LayerOrder, LayerOrderBuilder};

use crate::crease_marks;
use crate::fold::apply::{Arrival, Arrived, Refold, letter_from_order};
use crate::fold::closure::Analysis;
use crate::fold::layers::{FlatLayers, Layers};
use crate::fold::score::{self, Piece};
use crate::fold::{FoldAnalysis, FoldReport};
use crate::isometry::Isometry;
use crate::motion::Polygon;
use crate::numerics::TOL;
use crate::pattern::{Crease, CreaseKind, EdgeId, Face, FaceId, Letter};
use crate::refusal::FoldRefusal;
use crate::state::{Geometry, State, StateParts, Topology};
use crate::unordered::Unordered;

use super::super::angle::{FoldAngle, Turn, letter_of, sign_of, signed_units};
use super::super::edit::ring_direction;
use super::super::flat::{self, Normalised, Upward};
use super::super::layers::PlaneLayers;
use super::super::plane::PlaneView;
use super::super::pose::{Pose, dot, lift, norm};
use super::super::refusal::{SpatialRefusal, SpatialRefused};
use super::super::sides::SideOrder;
use super::super::{Admitted, SpatialParts};
use super::parent::Parent;
use super::sheets::Sheets;
use super::sweep::{self, Stop, Way};
use super::turn::TurnLine;
use super::{Hinge, SpatialFold, SpatialFoldReport, SpatialFolded};

type Point = [f64; 2];

/// What landing reads: the parent, Π, Π's closure on its layers, every
/// face of the parent that moves, which vertices lie on ℓ, the turn and the
/// op.
pub(super) struct Plan<'p, 'a> {
    pub(super) parent: &'p Parent<'a>,
    pub(super) plane: usize,
    /// The parent's plane whose up a tuck's sides are read toward (the
    /// analysis's `tuck`): Π, except for a fold that stands set to flat,
    /// tucked in the plane its movers land in (`super::placements`).
    pub(super) tuck_plane: usize,
    pub(super) analysis: &'p Analysis,
    pub(super) moving: &'p [bool],
    pub(super) on_axis: &'p [bool],
    pub(super) turn: &'p TurnLine,
    pub(super) op: &'p SpatialFold,
}

/// A face of the landed parts and where it came from.
#[derive(Debug, Clone)]
struct NewFace {
    face: Face,
    moving: bool,
    /// The parent's face position.
    old: usize,
    /// Which part of the parent face it is: the face whole, or the piece of
    /// a face the fold splits on ℓ's moving or stationary side.
    piece: Piece,
}

/// What turning the hinges changed.
#[derive(Debug, Clone, Default)]
pub(super) struct Turned {
    hinges: Vec<Hinge>,
    unfolded: Vec<EdgeId>,
    refolded: Vec<Refold>,
    /// The hinges that ended folded flat, as `(crease position, index in
    /// hinges, index in refolded)`. A full fold's letter is the order's to
    /// say, as validity 4 and the flat landing read it (±180° are one
    /// angle): the turn's sign is its placeholder until the order is known.
    full: Vec<(usize, usize, Option<usize>)>,
    /// How many hinges the order's letters turned the other way about ℓ
    /// from the turn's sign.
    flipped: usize,
    /// The largest turn, in units, a hinge the order turned back made the
    /// other way: from where it stood to the full fold the order gives it.
    back: u32,
}

impl Turned {
    /// Record the letter the order gives the full fold `entry`.
    fn set_letter(&mut self, (_, i, r): (usize, usize, Option<usize>), letter: Letter) {
        if let Some(hinge) = self.hinges.get_mut(i) {
            let to = sign_of(letter) * i64::from(FoldAngle::FULL_UNITS);
            if hinge.to != to {
                self.flipped += 1;
                // From 0 at a full turn that is the turn itself; from a
                // crease standing at ρ, set to flat in another plane, it is
                // the way round: 180° + |ρ|.
                let made = u32::try_from((to - hinge.from).unsigned_abs()).unwrap_or(u32::MAX);
                self.back = self.back.max(made);
            }
            hinge.to = to;
        }
        if let Some(refold) = r.and_then(|r| self.refolded.get_mut(r)) {
            refold.letter = letter;
        }
    }

    /// Which way about ℓ the hinges ended turned (see the module docs): the
    /// turn's way unless the order's letters turned some back, and both when
    /// they turned some back and not others.
    fn swept(&self) -> Swept {
        match self.flipped {
            0 => Swept::Forward,
            n if n == self.hinges.len() => Swept::Back,
            _ => Swept::Both,
        }
    }
}

/// Which way about ℓ a landed fold's hinges ended turned.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Swept {
    /// The way the turn goes: every partial fold, and a full fold whose
    /// letters the order kept.
    Forward,
    /// The other way: a full fold whose letters the order changed, every
    /// one (a valley tucked under its own stationary piece lands the
    /// mountain fold's state).
    Back,
    /// Some each way, which no one turn about ℓ makes.
    Both,
}

/// A landed fold, and which way about ℓ its hinges ended turned.
#[derive(Debug, Clone)]
pub(super) struct Landed {
    pub(super) folded: SpatialFolded,
    pub(super) swept: Swept,
    /// For hinges the order turned back, how far they turned the other way,
    /// in units: what the motion check sweeps back (`super::stopped_back`).
    /// The fold's turn when every such hinge started at 0, as at every full
    /// turn; more for a crease standing at ρ set to flat in another plane
    /// and tucked the other way round, which turns by 180° + |ρ|. Zero when
    /// none was turned back.
    pub(super) back: u32,
}

/// A crease between a mover and a stayer once Π's moving faces are split:
/// the hinge the turn moves, or why there can be none (step 2).
#[derive(Debug, Clone)]
enum Pivot {
    Hinge(Pivoting),
    /// A crease off ℓ between moving and staying paper, which would tear
    /// (`degenerate_split`), or a defect.
    Refused(SpatialRefused),
}

/// A hinge, before the turn.
#[derive(Debug, Clone)]
struct Pivoting {
    /// The crease's position in the landed parts.
    k: usize,
    crease: Crease,
    /// The sign of the turn about the crease as its moving face's ring runs
    /// along it: the crease's angle goes from `from` to `from + s·θ`.
    s: i64,
    /// Its signed angle before the turn, in units.
    from: i64,
    /// A chord the split made.
    chord: bool,
}

/// The fold's split (step 1) and its hinges before they turn (step 2): what
/// the motion check sweeps and what the landing turns.
#[derive(Debug, Clone)]
pub(super) struct Split {
    new_faces: Vec<NewFace>,
    child_of: Vec<Vec<usize>>,
    /// The landed parts with every hinge still at its parent angle.
    child: SpatialParts,
    topology: Topology,
    /// The root's position.
    root: usize,
    /// Per crease between a mover and a stayer, in crease order.
    pivots: Vec<Pivot>,
    /// Per parent face: whether the fold split it.
    split: Vec<bool>,
    created: Vec<EdgeId>,
    split_count: usize,
    /// The sheets of planes perpendicular to ℓ, which the motion check
    /// slides per sheet and the landing orders by (`super::sheets`).
    sheets: Sheets,
}

impl Split {
    /// Step 1 and the hinges of step 2, for any turn.
    pub(super) fn new(plan: &Plan<'_, '_>) -> Result<Split, SpatialRefused> {
        let parent = plan.parent;
        let parts: &SpatialParts = &parent.parts;
        let analysis = plan.analysis;
        let nf = parts.faces.len();
        let classified = &analysis.classified;
        // Π's moving faces that cross ℓ; paper off Π moves whole.
        let split: Vec<bool> = (0..nf)
            .map(|f| analysis.moving[f] && analysis.has_stationary[f])
            .collect();
        let step = parts.step + 1;
        let scored = score::score(
            parts.pattern(),
            parent.topology,
            &classified.classes,
            &classified.distances,
            &split,
            step,
            parts.next_ids(),
        )?;
        let new_faces: Vec<NewFace> = scored
            .faces
            .iter()
            .map(|s| NewFace {
                face: s.face.clone(),
                moving: match s.piece {
                    Piece::Whole => plan.moving[s.old],
                    Piece::Positive => true,
                    Piece::Negative => false,
                },
                old: s.old,
                piece: s.piece,
            })
            .collect();
        let pending_from = scored.chords_from();
        let score::Scored {
            vertices,
            child_of,
            creases,
            created,
            split: split_count,
            ..
        } = scored;
        // The flat landing's rule: the root keeps a part that stays.
        let root = {
            let r = parts
                .face_position(parts.root)
                .ok_or(FoldRefusal::UnknownRoot { face: parts.root })?;
            child_of[r]
                .iter()
                .copied()
                .find(|&a| !new_faces[a].moving)
                .or_else(|| new_faces.iter().position(|n| !n.moving))
                .ok_or(FoldRefusal::NothingStays)?
        };
        // A crease ℓ crosses lies in Π between two of its faces, so it is
        // never open (validity 3): every open angle stays on its crease.
        let mut open = BTreeMap::new();
        for (&edge, &angle) in &parts.open {
            if creases.binary_search_by_key(&edge, |c| c.id).is_err() {
                return Err(internal(format!("the fold cut open crease {edge}")));
            }
            open.insert(edge, angle);
        }
        let marks = crease_marks::carry(&parts.marks, &vertices, &creases);
        let child = SpatialParts {
            sheet: parts.sheet.clone(),
            vertices,
            creases,
            faces: new_faces.iter().map(|n| n.face.clone()).collect(),
            marks,
            view: parts.view,
            step,
            open,
            order: SideOrder::new(),
            root: new_faces[root].face.id,
            root_pose: parent.poses[new_faces[root].old],
        };
        let topology = Topology::build(child.pattern())?;
        let pivots = pivots(plan, &child, &topology, &new_faces, pending_from);
        let sheets = Sheets::new(
            parent,
            plan.turn,
            &child,
            &topology,
            &new_faces.iter().map(|n| n.moving).collect::<Vec<_>>(),
            &new_faces.iter().map(|n| n.old).collect::<Vec<_>>(),
        );
        Ok(Split {
            new_faces,
            child_of,
            child,
            topology,
            root,
            pivots,
            split,
            created,
            split_count,
            sheets,
        })
    }

    /// The split's sheets (`super::sheets`).
    pub(super) fn sheets(&self) -> &Sheets {
        &self.sheets
    }

    /// The hinges' own limit `way` about ℓ (step 2): the largest turn before
    /// one of them would fold past flat, the least `180° − s·ρ` (`180° +
    /// s·ρ` back), below a whole turn; the tear the split found, if any.
    pub(super) fn room(&self, way: Way) -> Result<u32, SpatialRefused> {
        let full = i64::from(FoldAngle::FULL_UNITS);
        let mut room = i64::from(Turn::WHOLE_UNITS) - 1;
        for pivot in &self.pivots {
            let hinge = match pivot {
                Pivot::Hinge(hinge) => hinge,
                Pivot::Refused(refused) => return Err(refused.clone()),
            };
            let s = match way {
                Way::Forward => hinge.s,
                Way::Back => -hinge.s,
            };
            room = room.min(full - s * hinge.from);
        }
        Ok(u32::try_from(room.max(0)).unwrap_or(0))
    }

    /// The parent's plane every hinge lands its moving face flat in, turned
    /// by `turn`: when each ends folded flat (at ±180°, or within Edit's flat
    /// snap of it, as step 2 turns it), the plane of the faces they hold
    /// still, one for them all. With every mover in Π, Π turned rigidly
    /// about ℓ is then that plane, so every mover lands flat in it. None
    /// for a fold with no hinge, a hinge left open or turned past flat, a
    /// tear, or hinges holding paper of different planes.
    pub(super) fn landing_plane(&self, parent: &Parent<'_>, turn: Turn) -> Option<usize> {
        let theta = i64::from(turn.units());
        let full = i64::from(FoldAngle::FULL_UNITS);
        let mut plane = None;
        for pivot in &self.pivots {
            let Pivot::Hinge(hinge) = pivot else {
                return None;
            };
            let to = hinge.from + hinge.s * theta;
            let flat = to.abs() == full
                || (to != 0
                    && to.abs() < full
                    && FoldAngle::snaps_to_full(to.unsigned_abs() as u32));
            if !flat {
                return None;
            }
            let [a, b] = self.topology.crease_faces[hinge.k][..] else {
                return None;
            };
            let staying = if self.new_faces[a].moving { b } else { a };
            let held = *parent.plane_of.get(self.new_faces.get(staying)?.old)?;
            match plane {
                Some(known) if known != held => return None,
                _ => plane = Some(held),
            }
        }
        plane
    }

    /// The paper as the motion check reads it (plan, "Motion"): every landed
    /// face as it lies before the turn, its parent face's pose on the split's
    /// vertices, moving or staying, named by its landed position.
    pub(super) fn polygons(&self, parent: &Parent<'_>) -> (Vec<Polygon>, Vec<Polygon>) {
        let mut moving = Vec::new();
        let mut staying = Vec::new();
        for (a, n) in self.new_faces.iter().enumerate() {
            let pose = parent.poses[n.old];
            let polygon = Polygon {
                id: a as u32,
                points: n
                    .face
                    .ring
                    .iter()
                    .map(|v| pose.apply2(self.child.vertices[v.index()]))
                    .collect(),
            };
            if n.moving {
                moving.push(polygon);
            } else {
                staying.push(polygon);
            }
        }
        (moving, staying)
    }

    /// The parent face the landed face at position `a` is or was split from.
    pub(super) fn parent_face(&self, parent: &Parent<'_>, a: usize) -> Option<FaceId> {
        let n = self.new_faces.get(a)?;
        parent.parts.faces.get(n.old).map(|f| f.id)
    }

    /// Whether the moving landed face at position `a` meeting the staying
    /// one at `b` is a hinge folding flat on itself (plan, "Past a half
    /// turn"): one of Π's own movers meeting the piece ℓ splits off a face
    /// that moves, which only past flat it would pass through, the hinge's
    /// own limit (`folds_past_flat`) and no stop.
    pub(super) fn hinge_own(&self, plan: &Plan<'_, '_>, a: usize, b: usize) -> bool {
        let (Some(m), Some(s)) = (self.new_faces.get(a), self.new_faces.get(b)) else {
            return false;
        };
        plan.analysis.moving[m.old] && s.piece == Piece::Negative
    }

    /// The motion check on the split `way` about ℓ over `extent` units
    /// (`super::sweep`): where the paper would first pass through paper, if
    /// anywhere.
    pub(super) fn sweep(
        &self,
        plan: &Plan<'_, '_>,
        way: Way,
        extent: u32,
    ) -> Result<Option<Stop>, SpatialRefused> {
        sweep::first_stop(self, plan, way, extent)
    }

    /// Past the hinges' own limit `extent` the way the turn goes, the paper
    /// the motion meets there (`super::sweep::stop_at_limit`): the stop a turn
    /// past the limit is refused at, when it is not the hinge's own.
    pub(super) fn stop_at_limit(
        &self,
        plan: &Plan<'_, '_>,
        extent: u32,
    ) -> Result<Option<Stop>, SpatialRefused> {
        sweep::stop_at_limit(self, plan, extent)
    }

    /// [`Split::stop_at_limit`] for a way clear over its whole `extent`, as
    /// the reach asks it (`super::sweep::met_at_limit`): the same answer,
    /// read from the paper that touches at the limit.
    pub(super) fn met_at_limit(
        &self,
        plan: &Plan<'_, '_>,
        extent: u32,
    ) -> Result<Option<Stop>, SpatialRefused> {
        sweep::met_at_limit(self, plan, extent)
    }

    /// Step 2: every hinge turned by `turn`, on a copy of the landed parts.
    /// A hinge the turn takes past flat is refused (`folds_past_flat`, the
    /// hinge's own limit), as is a tear the split found, in crease order.
    pub(super) fn turn(&self, turn: Turn) -> Result<(SpatialParts, Turned), SpatialRefused> {
        let theta = i64::from(turn.units());
        let full = i64::from(FoldAngle::FULL_UNITS);
        let mut child = self.child.clone();
        let mut turned = Turned::default();
        for pivot in &self.pivots {
            let hinge = match pivot {
                Pivot::Hinge(hinge) => hinge,
                Pivot::Refused(refused) => return Err(refused.clone()),
            };
            let crease = &hinge.crease;
            let from = hinge.from;
            let mut to = from + hinge.s * theta;
            if to.abs() > full {
                return Err(SpatialRefusal::FoldsPastFlat {
                    edge: crease.id,
                    from,
                    to,
                }
                .into());
            }
            if to != 0 && FoldAngle::snaps_to_full(to.unsigned_abs() as u32) {
                to = to.signum() * full;
            }
            child.open.remove(&crease.id);
            let kind = if to == 0 {
                CreaseKind::Flat(crease.kind.letter().unwrap_or(Letter::Valley))
            } else {
                if to.abs() < full {
                    let angle = FoldAngle::from_units(to.unsigned_abs() as u32)
                        .ok_or_else(|| internal(format!("{to} units is no open angle")))?;
                    child.open.insert(crease.id, angle);
                }
                CreaseKind::Folded(letter_of(to))
            };
            child.creases[hinge.k].kind = kind;
            let mut refold = None;
            match (crease.kind, kind) {
                (CreaseKind::Folded(_), CreaseKind::Flat(_)) => turned.unfolded.push(crease.id),
                (CreaseKind::Flat(remembered), CreaseKind::Folded(letter)) if !hinge.chord => {
                    refold = Some(turned.refolded.len());
                    turned.refolded.push(Refold {
                        edge: crease.id,
                        remembered,
                        letter,
                    });
                }
                _ => {}
            }
            if to.abs() == full {
                turned.full.push((hinge.k, turned.hinges.len(), refold));
            }
            turned.hinges.push(Hinge {
                edge: crease.id,
                from,
                to,
            });
        }
        turned.unfolded.sort_unstable();
        Ok((child, turned))
    }

    /// Steps 3 to 5 on the parts `child` whose hinges [`Split::turn`]
    /// turned as `turned` says.
    pub(super) fn land(
        &self,
        plan: &Plan<'_, '_>,
        child: SpatialParts,
        turned: Turned,
    ) -> Result<Landed, SpatialRefused> {
        let parent = plan.parent;
        let rotation = plan.turn.rotation();
        let predicted: Vec<Pose> = self
            .new_faces
            .iter()
            .map(|n| {
                let old = parent.poses[n.old];
                if n.moving {
                    rotation.compose(&old)
                } else {
                    old
                }
            })
            .collect();
        let landing = Landing {
            plan,
            sheets: &self.sheets,
            new_faces: self.new_faces.clone(),
            child_of: self.child_of.clone(),
            topology: self.topology.clone(),
            root: self.root,
            predicted,
            split: self.split.clone(),
            turned,
            created: self.created.clone(),
            split_count: self.split_count,
        };
        if child.open.is_empty() {
            landing.flat(child)
        } else {
            landing.spatial(child)
        }
    }
}

/// Step 2's creases: every crease of the landed parts between a mover and a
/// stayer, in crease order, as the hinge it is or why it cannot be one.
fn pivots(
    plan: &Plan<'_, '_>,
    child: &SpatialParts,
    topology: &Topology,
    new_faces: &[NewFace],
    pending_from: usize,
) -> Vec<Pivot> {
    let parent = plan.parent;
    let old_vertices = parent.parts.vertices.len();
    let mut out = Vec::new();
    for k in 0..child.creases.len() {
        let [f, g] = match topology.crease_faces[k][..] {
            [f, g] => [f, g],
            _ => continue,
        };
        if new_faces[f].moving == new_faces[g].moving {
            continue;
        }
        let chord = k >= pending_from;
        let crease = child.creases[k].clone();
        // A new vertex is a crossing of ℓ, on it by construction.
        let on_line = chord
            || crease
                .vertices
                .iter()
                .all(|v| v.index() >= old_vertices || plan.on_axis[v.index()]);
        if !on_line {
            out.push(Pivot::Refused(
                FoldRefusal::DegenerateSplit {
                    face: new_faces[f].face.id,
                }
                .into(),
            ));
            continue;
        }
        let m = if new_faces[f].moving { f } else { g };
        let Some(d) = ring_direction(&child.faces, &child.vertices, &crease, m) else {
            out.push(Pivot::Refused(internal(format!(
                "crease {} is on no ring of its face",
                crease.id
            ))));
            continue;
        };
        let direction = parent.poses[new_faces[m].old].rotate(lift(d));
        let along = dot(plan.turn.axis, direction);
        if along.abs() < 0.5 * norm(direction) {
            out.push(Pivot::Refused(internal(format!(
                "hinge {} does not run along the fold line",
                crease.id
            ))));
            continue;
        }
        let from = if chord {
            0
        } else {
            signed_units(&crease, &child.open).unwrap_or(0)
        };
        out.push(Pivot::Hinge(Pivoting {
            k,
            crease,
            s: if along > 0.0 { 1 } else { -1 },
            from,
            chord,
        }));
    }
    out
}

/// The fold's report, in the flat kernel's terms where they apply.
fn report(
    plan: &Plan<'_, '_>,
    new_faces: &[NewFace],
    created: Vec<EdgeId>,
    turned: Turned,
    split: usize,
) -> SpatialFoldReport {
    let parts = &plan.parent.parts;
    let analysis = plan.analysis;
    let (line, side) = analysis.axis().line_and_side();
    let ids = |keep: &dyn Fn(usize) -> bool| -> Vec<FaceId> {
        (0..parts.faces.len())
            .filter(|&f| keep(f))
            .map(|f| parts.faces[f].id)
            .collect()
    };
    SpatialFoldReport {
        fold: FoldReport {
            analysis: FoldAnalysis {
                line,
                side,
                snap: analysis.classified.snap,
                direction: analysis.direction,
                flaps: analysis.flaps.clone(),
                picked: analysis.picked.clone(),
                added: analysis.added.clone(),
                moving: ids(&|f| plan.moving[f]),
            },
            moving_faces: new_faces
                .iter()
                .filter(|n| n.moving)
                .map(|n| n.face.id)
                .collect(),
            created,
            unfolded: turned.unfolded,
            refolded: turned.refolded,
            split,
        },
        plane: plan.plane,
        carried: ids(&|f| plan.moving[f] && !analysis.moving[f]),
        hinges: turned.hinges,
        pivot: plan.turn.pivot,
        axis: plan.turn.axis,
    }
}

/// The landed parts' faces, and what the order and the state are built
/// from.
struct Landing<'l, 'p, 'a> {
    plan: &'l Plan<'p, 'a>,
    /// The sheets that slid, and the order they slid in.
    sheets: &'l Sheets,
    new_faces: Vec<NewFace>,
    child_of: Vec<Vec<usize>>,
    topology: Topology,
    /// The root's position.
    root: usize,
    /// Per landed face: its predicted pose, in the parent's model frame.
    predicted: Vec<Pose>,
    /// Per parent face: whether the fold split it.
    split: Vec<bool>,
    /// The hinges turned, the full folds' letters still the turn's.
    turned: Turned,
    /// The creases the fold made.
    created: Vec<EdgeId>,
    /// How many faces it split.
    split_count: usize,
}

impl Landing<'_, '_, '_> {
    /// The landed fold with its report, once the full folds' letters are
    /// known.
    fn landed(self, state: Normalised) -> Landed {
        let swept = self.turned.swept();
        let back = self.turned.back;
        let report = report(
            self.plan,
            &self.new_faces,
            self.created,
            self.turned,
            self.split_count,
        );
        Landed {
            folded: SpatialFolded { state, report },
            swept,
            back,
        }
    }

    /// Step 5 with no crease open: a flat state (D5).
    fn flat(mut self, child: SpatialParts) -> Result<Landed, SpatialRefused> {
        let plan = self.plan;
        let up = plan.op.up.map(|side| Upward {
            on: plan.op.on,
            side,
        });
        // A root lying exactly on the table lies there with all its paper,
        // so it is laid as it is: the flat kernel's root isometry, to the
        // bit. Any other is asked by Edit's bars, as the return to flat asks.
        let (root_isometry, rebase) = match child.root_pose.restrict().filter(|t| t.is_rigid(TOL)) {
            Some(iso) => (iso, None),
            None => {
                let relative = child.as_flat(Isometry::IDENTITY);
                let geometry = Geometry::derive(&relative, &self.topology, self.root, TOL)?;
                flat::landed_root(&child, &geometry, up)?
            }
        };
        let mut next = child.as_flat(root_isometry);
        let geometry = Geometry::derive(&next, &self.topology, self.root, TOL)?;
        let to_landed = rebase.unwrap_or(Pose::IDENTITY);
        for (a, n) in self.new_faces.iter().enumerate() {
            let landed = Pose::embed(&geometry.isometries[a]);
            let predicted = to_landed.compose(&self.predicted[a]);
            let points = n.face.ring.iter().map(|v| next.vertices[v.index()]);
            let residual = landed.distance_on(&predicted, points);
            if residual > TOL || residual.is_nan() {
                return Err(FoldRefusal::PredictionMismatch {
                    face: n.face.id,
                    residual,
                }
                .into());
            }
        }
        // A tuck's sides are its plane's up and down (Π's, or the plane a
        // fold that stands set to flat lands in); the landed frame's up is
        // that plane's, re-based.
        let same_up = plan
            .parent
            .frame(plan.tuck_plane)
            .is_some_and(|frame| to_landed.rotate(frame.up)[2] > 0.0);
        let order = self.flat_order(&next, &geometry, same_up)?;
        next.order = order;
        // The full folds' letters from the order, as the flat landing
        // derives a new crease's and a refold's.
        let full = std::mem::take(&mut self.turned.full);
        for entry in full {
            let k = entry.0;
            let crease = &next.creases[k];
            let [f, g] = match self.topology.crease_faces[k][..] {
                [f, g] => [f, g],
                _ => {
                    return Err(FoldRefusal::CreaseFaceCount {
                        edge: crease.id,
                        faces: self.topology.crease_faces[k].len(),
                    }
                    .into());
                }
            };
            let letter = letter_from_order(
                crease.id,
                [f, g].map(|x| (next.faces[x].id, geometry.isometries[x].front_up())),
                &next.order,
            )?;
            next.creases[k].kind = CreaseKind::Folded(letter);
            self.turned.set_letter(entry, letter);
        }
        let touched: BTreeSet<FaceId> = self
            .new_faces
            .iter()
            .filter(|n| n.moving || self.split[n.old])
            .map(|n| n.face.id)
            .collect();
        let state = match plan.parent.flat {
            Some(parent) => State::make_after(next, parent, &touched)?,
            None => State::make(next)?,
        };
        Ok(self.landed(Normalised::Flat { state, rebase }))
    }

    /// The flat result's order, as `above` in its frame: the flat kernel's
    /// carry and placement (`crate::fold::apply`), with the parent's sides
    /// carried and each new pair placed by the side its mover arrives from.
    fn flat_order(
        &self,
        next: &StateParts,
        geometry: &Geometry,
        same_up: bool,
    ) -> Result<LayerOrder, SpatialRefused> {
        let parts = &self.plan.parent.parts;
        let landed = FlatLayers::new(next, &self.topology, geometry);
        let arrival = Arrival::new(&landed);
        let touched_old = self.touched_old();
        let front_up = |a: usize| geometry.isometries[a].front_up();
        let mut order = LayerOrderBuilder::with_capacity(parts.order.len());
        for (pair, lo_on_hi_front) in parts.order.pairs() {
            let (Some(f), Some(g)) = (
                parts.face_position(pair.lo()),
                parts.face_position(pair.hi()),
            ) else {
                continue;
            };
            if !touched_old[f] && !touched_old[g] {
                let (a, b) = (self.child_of[f][0], self.child_of[g][0]);
                if lo_on_hi_front == front_up(b) {
                    arrival.set(&mut order, a, b)?;
                } else {
                    arrival.set(&mut order, b, a)?;
                }
                continue;
            }
            for &a in &self.child_of[f] {
                for &b in &self.child_of[g] {
                    if self.new_faces[a].moving != self.new_faces[b].moving
                        || !arrival.overlap(a, b)
                    {
                        continue;
                    }
                    if lo_on_hi_front == front_up(b) {
                        arrival.set(&mut order, a, b)?;
                    } else {
                        arrival.set(&mut order, b, a)?;
                    }
                }
            }
        }
        let tuck = self.plan.analysis.tuck.as_ref();
        arrival.place::<SpatialRefused>(
            &self.arrived(),
            |a, b| match tuck {
                // The block ends under the faces the tuck puts above it,
                // which are above toward Π's up.
                Some(tuck) => Ok(tuck.ends_above[self.new_faces[b].old] != same_up),
                None => Ok(self.arrives_on_front(&landed, a, b)? == front_up(b)),
            },
            || {
                let narrow = Unordered::new(next.clone(), [])?;
                Ok(!narrow.problem().ambiguities().is_empty())
            },
            &mut order,
        )?;
        Ok(order.build())
    }

    /// Step 5 with a crease open: Edit's gate and validity 1–8b.
    fn spatial(mut self, child: SpatialParts) -> Result<Landed, SpatialRefused> {
        let mut admitted = Admitted::new(child)?;
        let vertices = &admitted.parts().vertices;
        for (a, n) in self.new_faces.iter().enumerate() {
            let points = n.face.ring.iter().map(|v| vertices[v.index()]);
            let residual = admitted.poses()[a].distance_on(&self.predicted[a], points);
            if residual > TOL || residual.is_nan() {
                return Err(FoldRefusal::PredictionMismatch {
                    face: n.face.id,
                    residual,
                }
                .into());
            }
        }
        let order = self.spatial_order(&admitted)?;
        // The full folds' letters from the order: a valley's faces each lie
        // on the other's front. A full fold turns the same either way, so
        // its letter moves no face, but Edit's closure reads it (Maekawa):
        // a letter the order changes is admitted again.
        let full = std::mem::take(&mut self.turned.full);
        let mut letters = Vec::with_capacity(full.len());
        let mut changed = false;
        for entry in full {
            let k = entry.0;
            let parts = admitted.parts();
            let crease = &parts.creases[k];
            let [f, g] = match admitted.derived.topology.crease_faces[k][..] {
                [f, g] => [f, g],
                _ => {
                    return Err(FoldRefusal::CreaseFaceCount {
                        edge: crease.id,
                        faces: admitted.derived.topology.crease_faces[k].len(),
                    }
                    .into());
                }
            };
            let (id_f, id_g) = (parts.faces[f].id, parts.faces[g].id);
            let poses = admitted.poses();
            if dot(poses[f].normal(), poses[g].normal()) > 0.0 {
                return Err(FoldRefusal::HingeOrientation {
                    edge: crease.id,
                    faces: [id_f, id_g],
                    kind: "folded",
                }
                .into());
            }
            let valley = order.side(id_f, id_g, false).ok_or_else(|| {
                SpatialRefused::from(SpatialRefusal::OrderMissingPairs {
                    pairs: FacePair::new(id_f, id_g).into_iter().collect(),
                })
            })?;
            let letter = if valley {
                Letter::Valley
            } else {
                Letter::Mountain
            };
            changed |= crease.kind != CreaseKind::Folded(letter);
            letters.push((entry, letter));
        }
        if changed {
            let mut parts = admitted.parts().clone();
            for &((k, ..), letter) in &letters {
                parts.creases[k].kind = CreaseKind::Folded(letter);
            }
            admitted = Admitted::new(parts)?;
        }
        for (entry, letter) in letters {
            self.turned.set_letter(entry, letter);
        }
        let state = admitted.with_order(order)?;
        Ok(self.landed(Normalised::Spatial(state)))
    }

    /// A 3D result's order: the parent's sides carried, and each new pair
    /// placed, plane by plane, by the side its mover arrives from.
    fn spatial_order(&self, admitted: &Admitted) -> Result<SideOrder, SpatialRefused> {
        let parts = admitted.parts();
        let topology = &admitted.derived.topology;
        let planes = admitted.planes();
        let plane_of = admitted.plane_of();
        let poses = admitted.poses();
        let same_facing = |a: usize, b: usize| dot(poses[a].normal(), poses[b].normal()) > 0.0;
        let overlap = |a: usize, b: usize| {
            plane_of[a] == plane_of[b]
                && planes
                    .get(plane_of[a])
                    .and_then(|view| Some(convex::overlaps(view.image(a)?, view.image(b)?)))
                    .unwrap_or(false)
        };
        let parent = &self.plan.parent.parts;
        let touched_old = self.touched_old();
        let mut sides = SideOrder::new();
        for (pair, lo_on_hi_front) in parent.order.pairs() {
            let (Some(f), Some(g)) = (
                parent.face_position(pair.lo()),
                parent.face_position(pair.hi()),
            ) else {
                continue;
            };
            if !touched_old[f] && !touched_old[g] {
                sides.set_pair(pair, lo_on_hi_front);
                continue;
            }
            for &a in &self.child_of[f] {
                for &b in &self.child_of[g] {
                    if self.new_faces[a].moving != self.new_faces[b].moving || !overlap(a, b) {
                        continue;
                    }
                    let (id_a, id_b) = (parts.faces[a].id, parts.faces[b].id);
                    sides.set(id_a, id_b, lo_on_hi_front, same_facing(a, b));
                }
            }
        }

        let arrived = self.arrived();
        let tuck = self.plan.analysis.tuck.as_ref();
        let up = self
            .plan
            .parent
            .frame(self.plan.tuck_plane)
            .map(|frame| frame.up);
        for view in planes {
            let members = view.members();
            let moves = |a: &usize| self.new_faces[*a].moving;
            // Only a plane holding both movers and stayers has new pairs.
            let mixed = members.iter().any(moves) && !members.iter().all(moves);
            if !mixed {
                continue;
            }
            let layers = PlaneLayers::new(parts, topology, view);
            let arrival = Arrival::new(&layers);
            let same_up = up.is_some_and(|up| dot(view.frame().up, up) > 0.0);
            let mut placed = LayerOrderBuilder::default();
            arrival.place::<SpatialRefused>(
                &arrived,
                |a, b| match tuck {
                    Some(tuck) => Ok(tuck.ends_above[self.new_faces[b].old] != same_up),
                    None => {
                        let front = self.arrives_on_front(&layers, a, b)?;
                        let up = view.front_up(b).ok_or_else(|| {
                            internal(format!("face {} is not in its plane", parts.faces[b].id))
                        })?;
                        Ok(front == up)
                    }
                },
                || Ok(!view.problem().ambiguities().is_empty()),
                &mut placed,
            )?;
            for (pair, lo_above) in placed.build().pairs() {
                let (Some(lo_above), Some(lo), Some(hi)) = (
                    lo_above,
                    parts.face_position(pair.lo()),
                    parts.face_position(pair.hi()),
                ) else {
                    continue;
                };
                let Some(hi_up) = view.front_up(hi) else {
                    continue;
                };
                sides.set_pair(pair, lo_above == hi_up);
                self.pierce(admitted, view, &sides, lo, hi)?;
            }
        }
        Ok(sides)
    }

    /// The parent's faces whose pairs the carry reads anew: those that moved
    /// or were split.
    fn touched_old(&self) -> Vec<bool> {
        (0..self.child_of.len())
            .map(|f| self.plan.moving[f] || self.child_of[f].len() > 1)
            .collect()
    }

    /// The landed faces as the placement reads them: whether each moved, and
    /// the parent's face it is or was split from.
    fn arrived(&self) -> Vec<Arrived> {
        let parent = &self.plan.parent.parts;
        self.new_faces
            .iter()
            .map(|n| Arrived {
                moving: n.moving,
                parent: parent.faces[n.old].id,
            })
            .collect()
    }

    /// Whether the mover at position `a` arrives on the front of the stayer
    /// at `b`, the two overlapping in one plane of the landed paper `landed`
    /// (plan, "Arrival side"): against the mover's velocity at the end of
    /// the turn, which must point into one side of `b` over all their
    /// overlap, at more than the tolerance somewhere. A mover whose velocity
    /// lies in the plane over all the overlap slid across `b` there, and
    /// lies on the side its sheet had of `b`'s at the start, when their
    /// sheets were stacked then (validity 6's rule for a 0° crease:
    /// `super::sheets`); otherwise the arrival is edge on, refused.
    ///
    /// A mover in a plane through ℓ arrives face on, each of its points from
    /// the side of ℓ it lies on in that plane (its velocity there is square
    /// to the plane, as long as its distance from ℓ), so it too is read over
    /// the overlap: a face across ℓ, whose two sides arrive from opposite
    /// sides, lies on the side its overlap with `b` comes from, and is
    /// refused when that overlap lies across ℓ (#673's review). Read at the
    /// mover's whole centroid, it would take the side of whichever part of
    /// it is larger.
    fn arrives_on_front<L: Layers>(
        &self,
        landed: &L,
        a: usize,
        b: usize,
    ) -> Result<bool, SpatialRefused> {
        let turn = self.plan.turn;
        let to_sheet = landed.isometries()[a].inverse();
        let place = |p: Point| self.predicted[a].apply2(to_sheet.apply(p));
        let normal = self.predicted[b].normal();
        let image = &landed.images()[a];
        let points: Vec<Point> = convex::clip(image, &landed.images()[b]);
        let (lo, hi) = points
            .iter()
            .map(|&p| dot(turn.velocity(place(p)), normal))
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), w| {
                (lo.min(w), hi.max(w))
            });
        if hi <= TOL && lo < -TOL {
            Ok(true)
        } else if lo >= -TOL && hi > TOL {
            Ok(false)
        } else if hi <= TOL
            && lo >= -TOL
            && let Some(side) = self.sheets.stacked_side(a, b)
        {
            // It slid across `b` in their plane: in the order its sheet had
            // of `b`'s at the start (`super::sheets`).
            Ok(side)
        } else {
            let parent = &self.plan.parent.parts;
            Err(SpatialRefusal::EdgeOnContact {
                faces: [
                    parent.faces[self.new_faces[a].old].id,
                    parent.faces[self.new_faces[b].old].id,
                ],
            }
            .into())
        }
    }

    /// Paper landing flat across the hinge of paper standing up from its
    /// plane toward it (plan, "Arrival side"): for the new pair of the faces
    /// at positions `x` and `y` in `view`, a crease of either one that is
    /// open (the hinge of a face standing off the plane), the standing face
    /// rising toward the other's side, whose line runs through the other's
    /// inside. At zero thickness the two only touch, but the standing paper
    /// would pierce the paper lying across its hinge.
    fn pierce(
        &self,
        admitted: &Admitted,
        view: &PlaneView,
        sides: &SideOrder,
        x: usize,
        y: usize,
    ) -> Result<(), SpatialRefused> {
        let parts = admitted.parts();
        let topology = &admitted.derived.topology;
        let poses = admitted.poses();
        let parent = &self.plan.parent.parts;
        for (own, other) in [(x, y), (y, x)] {
            let (Some(iso), Some(across)) = (view.isometry(own), view.image(other)) else {
                continue;
            };
            let same_facing = dot(poses[own].normal(), poses[other].normal()) > 0.0;
            let Some(on_front) =
                sides.side(parts.faces[other].id, parts.faces[own].id, same_facing)
            else {
                continue;
            };
            for &k in &topology.face_creases[own] {
                let crease = &parts.creases[k];
                if !parts.open.contains_key(&crease.id) {
                    continue;
                }
                let Some(standing) = topology.across(k, own) else {
                    continue;
                };
                // A valley's other face rises toward this one's front, a
                // mountain's toward its back (Edit's measure, `edit.rs`).
                let rises_to_front = signed_units(crease, &parts.open).is_some_and(|rho| rho > 0);
                if rises_to_front != on_front {
                    continue;
                }
                let [a, b] = crease
                    .vertices
                    .map(|v| iso.apply(parts.vertices[v.index()]));
                if convex::segment_length_inside(a, b, across, TOL) > TOL {
                    return Err(SpatialRefusal::StandingPaperPierces {
                        edge: crease.id,
                        faces: [
                            parent.faces[self.new_faces[standing].old].id,
                            parent.faces[self.new_faces[other].old].id,
                        ],
                    }
                    .into());
                }
            }
        }
        Ok(())
    }
}

fn internal(message: String) -> SpatialRefused {
    SpatialRefusal::Internal { message }.into()
}
