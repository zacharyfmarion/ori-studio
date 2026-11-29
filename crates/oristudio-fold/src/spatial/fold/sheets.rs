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
//! staying one's front" (the faces of one sheet all face one way); and from
//! those, the walls a sliding sheet may not cross ([`Sheets::walls`]): the
//! hinges of paper standing toward it, and the folded edges of pockets it
//! lies inside, both of which no pair of faces stops. Every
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
    /// staying sheet of one plane perpendicular to ℓ, of two kinds.
    ///
    /// - **Hinges.** Every crease left open on a face of one, whose other
    ///   face stands toward the side the other sheet lies on, blocks that
    ///   sheet, when the two are stacked at the start; when they are not,
    ///   whichever way it stands, since they stop where they meet anyway and
    ///   a meeting at a hinge should stop where the hinge is first covered.
    /// - **Folded edges** ([`Sheets::folded_edges`]). A crease folded flat
    ///   on a face of one, whose other face lies folded back over it in the
    ///   plane, closes a pocket: it blocks every sheet of the other motion
    ///   stacked between the two at the start.
    ///
    /// Sheets stacked out of order stop as the turn starts and get none. A
    /// valley's other face rises toward this one's front, a mountain's
    /// toward its back (Edit's measure, `super::super::edit`), as the
    /// landing's own test of paper lying across a standing hinge reads it.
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
                    let hinge = wall_of(parent, child, old, k, f, standing, wall.blocks);
                    self.motion.add_wall(hinge);
                }
            }
        }
        for (k, f, g, t) in self.folded_edges(child, topology, moving, members, planes, &sheets_of)
        {
            let edge = wall_of(parent, child, old, k, f, g, t);
            self.motion.add_wall(edge);
        }
    }

    /// The folded edges' walls (see [`Sheets::walls`]), as `(k, f, g, t)`:
    /// the crease `k`, folded flat (180°) between the faces `f` and `g` of
    /// one plane perpendicular to ℓ, which move alike, blocks the sheet `t`
    /// of the other motion. `g` lies folded back over `f`, on its front for
    /// a valley, on its back for a mountain, and `f` the same way on `g`'s.
    /// A sheet stacked at the start between the two, on the side of each
    /// that the other lies on, is inside the pocket the fold closes: sliding
    /// across the crease, it would pass through the paper folded around it
    /// there. No pair of faces stops it (it slides across both, each in a
    /// sheet of its own, since a 180° crease joins them), and validity 6
    /// refuses it lying across the crease (Edit's taco-tortilla), so the
    /// crease blocks it. A sheet stacked over both, or with one only, slides
    /// on or meets the other, and a sheet stacked with neither meets them,
    /// so none of those is blocked here.
    fn folded_edges(
        &self,
        child: &SpatialParts,
        topology: &Topology,
        moving: &[bool],
        members: &[usize],
        planes: &[usize],
        sheets_of: &BTreeMap<usize, (BTreeSet<usize>, BTreeSet<usize>)>,
    ) -> Vec<(usize, usize, usize, usize)> {
        let plane_of: BTreeMap<usize, usize> = members
            .iter()
            .copied()
            .zip(planes.iter().copied())
            .collect();
        let mut found = Vec::new();
        for (&f, &plane) in members.iter().zip(planes) {
            let Some(creases) = topology.face_creases.get(f) else {
                continue;
            };
            for &k in creases {
                let crease = &child.creases[k];
                if !matches!(crease.kind, CreaseKind::Folded(_))
                    || child.open.contains_key(&crease.id)
                {
                    continue;
                }
                let Some(g) = topology.across(k, f) else {
                    continue;
                };
                // Once per crease, between faces of the plane moving alike.
                if g < f || moving[g] != moving[f] || plane_of.get(&g) != Some(&plane) {
                    continue;
                }
                let toward_front = signed_units(crease, &child.open).is_some_and(|r| r > 0);
                let Some((movers, stayers)) = sheets_of.get(&plane) else {
                    continue;
                };
                let others = if moving[f] { stayers } else { movers };
                for &t in others {
                    let inside = [f, g].iter().all(|&h| {
                        self.lies_on_front(t, self.of[h], moving[h]) == Some(toward_front)
                    });
                    if inside {
                        found.push((k, f, g, t));
                    }
                }
            }
        }
        found
    }

    /// Whether the sheet `t` lies on the front of the sheet `s` of the other
    /// motion (`s_moves` saying which moves), read from the side their
    /// stacked pairs had at the start; none when they were not stacked then
    /// or their pairs disagreed.
    fn lies_on_front(&self, t: usize, s: usize, s_moves: bool) -> Option<bool> {
        if s_moves {
            let &(s_on_t_front, same_facing) = self.stacked.get(&(s, t))?;
            s_on_t_front.map(|side| if same_facing { !side } else { side })
        } else {
            self.stacked.get(&(t, s))?.0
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

/// The wall of the crease `k` of `child`, an edge of the landed face `f`,
/// with the face `standing` on its other side, blocking the sheet `blocks`:
/// its two ends where `f`'s pose puts them as the turn starts.
fn wall_of(
    parent: &Parent<'_>,
    child: &SpatialParts,
    old: &[usize],
    k: usize,
    f: usize,
    standing: usize,
    blocks: usize,
) -> motion::Wall {
    let pose = parent.poses[old[f]];
    let segment = child.creases[k]
        .vertices
        .map(|v| pose.apply2(child.vertices[v.index()]));
    motion::Wall {
        on: f as u32,
        standing: standing as u32,
        segment,
        blocks: blocks as u32,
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
