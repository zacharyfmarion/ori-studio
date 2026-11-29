//! Sliding per sheet in the 3D fold (plan, "Motion (D1′)": "Sliding is per
//! sheet"; validity 6's rule for a 0° crease).
//!
//! Paper in a plane perpendicular to ℓ turns within that plane, so a mover
//! stacked there on paper that stays slides across it (the departure rule
//! leaves it, `super::moving`). In one plane, faces joined through creases
//! lying open (0°) are one flat sheet. The motion check judges a slide per
//! pair of sheets (`crate::motion`'s "Sliding is per sheet"): a pair that comes
//! to overlap while its sheets slide over each other goes on sliding; sheets
//! that meet for the first time, or again after coming apart, or whose
//! stacked pairs disagree, stop the fold. The landing then lays every pair
//! that slid in the order its sheets had at the start, which is what validity
//! 6 asks of a face lying across a 0° crease of a face it overlaps.
//!
//! [`Sheets`] reads both from the fold's split: its sheets (moving and
//! staying faces of the planes nearly perpendicular to ℓ, joined through
//! their 0° creases) and the side each pair of sheets stacked at the start
//! lies on, read from the parent's order as "the moving face lies on the
//! staying one's front" (the faces of one sheet all face one way). Every
//! other face is a sheet of its own, so a fold with no paper in such a plane,
//! which is nearly every fold and every fold of a flat parent, gives the
//! motion check no sheets at all.

use std::collections::{BTreeMap, BTreeSet};

use crate::motion;
use crate::pattern::CreaseKind;
use crate::state::Topology;

use super::super::SpatialParts;
use super::super::angle::signed_units;
use super::super::pose::{cross, dot, norm};
use super::parent::Parent;
use super::turn::TurnLine;

/// How far off perpendicular to ℓ a plane may lean, as the sine of the
/// angle between its up and ℓ, and still hold sheets: TOL. Paper in a plane
/// leaning that little stays within TOL of it over a turn of a radian at a
/// unit's distance from ℓ, so the walls, read in the plane
/// (`crate::motion::Wall`), are read where the paper is; a plane leaning
/// more turns paper out of itself faster than the departure rule's own bar
/// for a slide (its velocity in the plane within TOL), and its faces are
/// each a sheet of their own, as they always were. The motion check's own
/// stretches, over which it judges a slide, need the planes within Edit's
/// parallel bar (1e-7 rad), finer still.
const PERPENDICULAR: f64 = crate::numerics::TOL;

/// The sheets of a fold's split and the sides of those stacked at the start
/// (see the module docs).
#[derive(Debug, Clone, Default)]
pub(super) struct Sheets {
    /// The motion check's input: the landed faces of planes perpendicular
    /// to ℓ by sheet, and their stacked pairs' sides.
    motion: motion::Sheets,
    /// Per landed face position, its sheet: the least position joined to it
    /// through 0° creases in a plane perpendicular to ℓ, itself otherwise.
    of: Vec<usize>,
    /// Per moving and staying sheet stacked at the start: whether the moving
    /// one lies on the staying one's front, none when their stacked pairs
    /// disagree; and whether their fronts look the same way.
    stacked: BTreeMap<(usize, usize), (Option<bool>, bool)>,
}

impl Sheets {
    /// The sheets of the landed parts `child` (with `topology`), whose faces
    /// move as `moving` says and come from the parent's faces `old`, for the
    /// turn about `turn`'s line.
    pub(super) fn new(
        parent: &Parent<'_>,
        turn: &TurnLine,
        child: &SpatialParts,
        topology: &Topology,
        moving: &[bool],
        old: &[usize],
    ) -> Sheets {
        let n = moving.len();
        let mut sheets = Sheets {
            of: (0..n).collect(),
            ..Sheets::default()
        };
        // A flat parent's one plane is Π, which holds ℓ.
        if parent.flat.is_some() {
            return sheets;
        }
        let perpendicular: Vec<bool> = parent
            .planes
            .iter()
            .map(|view| norm(cross(turn.axis, view.frame().up)) <= PERPENDICULAR)
            .collect();
        let in_perpendicular = |a: usize| {
            old.get(a)
                .and_then(|&f| parent.plane_of.get(f))
                .is_some_and(|&p| perpendicular.get(p).copied().unwrap_or(false))
        };
        let members: Vec<usize> = (0..n).filter(|&a| in_perpendicular(a)).collect();
        if !(members.iter().any(|&a| moving[a]) && members.iter().any(|&a| !moving[a])) {
            return sheets;
        }

        // The sheets: faces joined through 0° creases, moving alike.
        for (k, crease) in child.creases.iter().enumerate() {
            if !matches!(crease.kind, CreaseKind::Flat(_)) {
                continue;
            }
            let Some(&[f, g]) = topology.crease_faces.get(k).map(Vec::as_slice) else {
                continue;
            };
            if moving[f] == moving[g] && in_perpendicular(f) && in_perpendicular(g) {
                let (rf, rg) = (root(&mut sheets.of, f), root(&mut sheets.of, g));
                let (lo, hi) = (rf.min(rg), rf.max(rg));
                sheets.of[hi] = lo;
            }
        }
        for a in 0..n {
            let r = root(&mut sheets.of, a);
            sheets.of[a] = r;
        }
        for &a in &members {
            sheets.motion.set_sheet(a as u32, sheets.of[a] as u32);
        }

        // The sides of the pairs stacked at the start, from the parent's
        // order: faces of a plane perpendicular to ℓ are never split by the
        // fold, so each is one landed face.
        let mut landed = vec![None; parent.parts.faces.len()];
        for (a, &f) in old.iter().enumerate() {
            if let Some(slot) = landed.get_mut(f) {
                *slot = match slot {
                    None => Some(Some(a)),
                    Some(_) => Some(None),
                };
            }
        }
        let landed_of = |f: usize| landed.get(f).copied().flatten().flatten();
        for (pair, lo_on_hi_front) in parent.parts.order.pairs() {
            let (Some(f), Some(g)) = (
                parent.parts.face_position(pair.lo()),
                parent.parts.face_position(pair.hi()),
            ) else {
                continue;
            };
            let (Some(a), Some(b)) = (landed_of(f), landed_of(g)) else {
                continue;
            };
            if moving[a] == moving[b] || !in_perpendicular(a) || !in_perpendicular(b) {
                continue;
            }
            let same_facing = dot(parent.poses[f].normal(), parent.poses[g].normal()) > 0.0;
            // Whether the moving face lies on the staying one's front.
            let (m, s, side) = if moving[a] {
                (a, b, lo_on_hi_front)
            } else if same_facing {
                (b, a, !lo_on_hi_front)
            } else {
                (b, a, lo_on_hi_front)
            };
            sheets.motion.set_side(m as u32, s as u32, side);
            let entry = sheets
                .stacked
                .entry((sheets.of[m], sheets.of[s]))
                .or_insert((Some(side), same_facing));
            if entry.0 != Some(side) {
                entry.0 = None;
            }
        }
        let planes: Vec<usize> = members.iter().map(|&a| parent.plane_of[old[a]]).collect();
        sheets.walls(parent, child, topology, moving, old, &members, &planes);
        sheets
    }

    /// The walls (`crate::motion::Wall`) between each moving and each
    /// staying sheet of one plane perpendicular to ℓ: every crease left open
    /// on a face of one, whose other face stands toward the side the other
    /// sheet lies on, blocks that sheet, when the two are stacked at the
    /// start; when they are not, whichever way it stands, since they stop
    /// where they meet anyway and a meeting at a hinge should stop where the
    /// hinge is first covered. Sheets stacked out of order stop as the turn
    /// starts and get none. A valley's other face rises toward this one's
    /// front, a mountain's toward its back (Edit's measure,
    /// `super::super::edit`), as the landing's own test of paper lying
    /// across a standing hinge reads it.
    #[allow(clippy::too_many_arguments)]
    fn walls(
        &mut self,
        parent: &Parent<'_>,
        child: &SpatialParts,
        topology: &Topology,
        moving: &[bool],
        old: &[usize],
        members: &[usize],
        planes: &[usize],
    ) {
        // Each plane's moving and staying sheets.
        let mut sheets_of: BTreeMap<usize, (BTreeSet<usize>, BTreeSet<usize>)> = BTreeMap::new();
        for (&a, &plane) in members.iter().zip(planes) {
            let (movers, stayers) = sheets_of.entry(plane).or_default();
            if moving[a] {
                movers.insert(self.of[a]);
            } else {
                stayers.insert(self.of[a]);
            }
        }
        // Walls on the staying sheet block the moving one, and walls on the
        // moving sheet the staying one.
        let mut blocking: Vec<Blocking> = Vec::new();
        for (movers, stayers) in sheets_of.values() {
            for &a in movers {
                for &b in stayers {
                    let (a_on_b, b_on_a) = match self.stacked.get(&(a, b)) {
                        Some(&(Some(a_on_b), same_facing)) => (
                            Some(a_on_b),
                            Some(if same_facing { !a_on_b } else { a_on_b }),
                        ),
                        Some(&(None, _)) => continue,
                        None => (None, None),
                    };
                    blocking.push(Blocking {
                        on: b,
                        toward_front: a_on_b,
                        blocks: a,
                    });
                    blocking.push(Blocking {
                        on: a,
                        toward_front: b_on_a,
                        blocks: b,
                    });
                }
            }
        }
        for wall in blocking {
            for &f in members.iter().filter(|&&f| self.of[f] == wall.on) {
                let Some(creases) = topology.face_creases.get(f) else {
                    continue;
                };
                for &k in creases {
                    let crease = &child.creases[k];
                    if !child.open.contains_key(&crease.id) {
                        continue;
                    }
                    let rises_to_front = signed_units(crease, &child.open).is_some_and(|r| r > 0);
                    let Some(standing) = topology.across(k, f) else {
                        continue;
                    };
                    if wall
                        .toward_front
                        .is_some_and(|front| front != rises_to_front)
                        || moving[standing] != moving[f]
                    {
                        continue;
                    }
                    let pose = parent.poses[old[f]];
                    let segment = crease
                        .vertices
                        .map(|v| pose.apply2(child.vertices[v.index()]));
                    self.motion.add_wall(motion::Wall {
                        on: f as u32,
                        standing: standing as u32,
                        segment,
                        blocks: wall.blocks as u32,
                    });
                }
            }
        }
    }

    /// The motion check's sheets.
    pub(super) fn motion(&self) -> &motion::Sheets {
        &self.motion
    }

    /// For a moving landed face `a` sliding across the staying one `b` in
    /// their plane: the side its sheet had of `b`'s as the fold started,
    /// whether it lies on `b`'s front; none when their sheets were not
    /// stacked then, or their stacked pairs disagreed.
    pub(super) fn stacked_side(&self, a: usize, b: usize) -> Option<bool> {
        let (sa, sb) = (*self.of.get(a)?, *self.of.get(b)?);
        self.stacked.get(&(sa, sb)).and_then(|&(side, _)| side)
    }
}

/// A sheet whose walls block another: those standing toward the side of it
/// the blocked sheet lies on (its front or back), or either when the two are
/// not stacked.
struct Blocking {
    on: usize,
    toward_front: Option<bool>,
    blocks: usize,
}

/// The root of `a`'s set, halving the path on the way.
fn root(of: &mut [usize], mut a: usize) -> usize {
    while of[a] != a {
        of[a] = of[of[a]];
        a = of[a];
    }
    a
}
