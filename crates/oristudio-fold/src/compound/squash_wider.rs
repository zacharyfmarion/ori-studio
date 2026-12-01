//! The squash read wider at one vertex ([`State::squash_wider_reading`]):
//! where every reading the squash always made of a flap is refused, the same
//! clicks read it three ways wider, each still a squash at one vertex.
//!
//! - **At either end of its spine.** The squash always read its flap at the
//!   spine's first end with a hinge, first along the spine's line, which is
//!   an accident of how the spine's crease was drawn: a mirrored flap read at
//!   its other end. Both ends are read.
//! - **Walls that need not nest.** A flap's walls of several plies are the
//!   first 2m layers at the flap point whose upper m and lower m are joined
//!   only by folded creases on one line, the spine: a wall's plies may be
//!   joined among themselves anywhere — a wall folded in two rides as one —
//!   not only wrapped round the other wall's in nested pairs; and a flap
//!   whose top two layers share a crease may still be several plies deep.
//!   The walls are the least 2m layers that read as a flap opened between
//!   them; an opening asked opens those walls elsewhere, as it always did.
//! - **Bounded by its hinge.** The flap is bounded by its hinge's line, as a
//!   drawn hinge bounds it (`super::squash`): paper beyond the line stays,
//!   and an upper wall that runs on across it is cut along it, its hinge
//!   folding there. Both walls must still be held along the hinge from the
//!   vertex by paper outside the flap — the lower folded over it, the upper
//!   folded over it or flat beside it — so a wall folded on itself is no
//!   hinge, and an upper wall held by its spine alone is still no squash.
//!
//! The motions, the creases and the checks are the squash's own; only which
//! paper is the flap is read wider. Only for an inferred hinge: a drawn one
//! names its vertex. Exactly one end must hold, or none is taken.

use oristudio_geometry::Line;

use crate::compound::squash::{Base, Flap, Growth, Squash, spine_ends};
use crate::numerics::TOL;
use crate::pattern::CreaseKind;
use crate::state::State;
use crate::view::Direction;

type Point = [f64; 2];

impl State {
    /// `op`'s flap read wider (see the module docs); none when no walls
    /// read, or the walls that read hold at both ends or at neither.
    pub(super) fn squash_wider_reading(&self, op: &Squash, direction: Direction) -> Option<Flap> {
        if op.hinge.is_some() {
            return None;
        }
        let (at, stack) = self.squash_stack(op, direction).ok()?;
        let regions: Vec<Vec<bool>> = stack.iter().map(|&f| self.squash_flat_region(f)).collect();
        for m in 1..=stack.len() / 2 {
            let base = |opening: usize| {
                self.squash_wider_walls(&stack, &regions, m, opening, at, direction)
            };
            // The walls are the least that read opened between them.
            let Some(between) = base(m) else {
                continue;
            };
            let mut found = self.squash_wider_ends(op, &between, direction);
            if found.is_empty() {
                continue;
            }
            // An opening asked opens those walls elsewhere.
            if let Some(opening) = op.opening.filter(|&k| k != m) {
                found = base(opening)
                    .map(|asked| self.squash_wider_ends(op, &asked, direction))
                    .unwrap_or_default();
            }
            return (found.len() == 1).then(|| found.remove(0));
        }
        None
    }

    /// The first 2m layers of `stack` as a flap's walls opened `opening`
    /// layers down: the upper m layers' paper and the lower m's, joined by
    /// folded creases on one line, the spine, and on no other. None when
    /// they are not joined that way, or the opening is not between two of
    /// its layers.
    fn squash_wider_walls(
        &self,
        stack: &[usize],
        regions: &[Vec<bool>],
        m: usize,
        opening: usize,
        at: Point,
        direction: Direction,
    ) -> Option<Base> {
        if opening == 0 || opening >= 2 * m {
            return None;
        }
        let nf = self.faces().len();
        let creases = self.creases();
        let topology = self.topology();
        let images = &self.geometry().vertex_images;
        let union = |set: &[Vec<bool>]| -> Vec<bool> {
            (0..nf)
                .map(|f| set.iter().any(|region| region[f]))
                .collect()
        };
        let (upper, lower) = (union(&regions[..m]), union(&regions[m..2 * m]));
        let spine: Vec<usize> = (0..creases.len())
            .filter(|&k| {
                let incident = &topology.crease_faces[k];
                creases[k].kind.is_folded()
                    && incident.iter().any(|&f| upper[f])
                    && incident.iter().any(|&f| lower[f])
            })
            .collect();
        let &first = spine.first()?;
        let [a, b] = creases[first].vertices.map(|v| images[v.index()]);
        let spine_line = Line::from_points(a, b)?;
        let on_spine = |k: &usize| {
            creases[*k]
                .vertices
                .iter()
                .all(|v| spine_line.distance_to_point(images[v.index()]) <= TOL)
        };
        if !spine.iter().all(on_spine) {
            return None;
        }
        let ends = spine_ends(self, &spine, &spine_line)?;
        Some(Base {
            plies: stack[..2 * m].to_vec(),
            layers: 2 * m,
            opening,
            lower_region: lower,
            spine,
            spine_line,
            ends,
            at,
            direction,
        })
    }

    /// The flap of `base` read at each end of its spine with a hinge,
    /// bounded by that hinge, both walls held along it from the vertex by
    /// paper outside the flap, and checked free and uncovered: every end
    /// that holds.
    fn squash_wider_ends(&self, op: &Squash, base: &Base, direction: Direction) -> Vec<Flap> {
        let creases = self.creases();
        let topology = self.topology();
        let images = &self.geometry().vertex_images;
        let Ok(vertices) = self.squash_vertices(op, base) else {
            return Vec::new();
        };
        vertices
            .into_iter()
            .filter_map(|vertex| {
                let reading = self
                    .squash_reading(op, base, vertex.bounded()?, Growth::Flat)
                    .ok()?;
                let walls = reading.walls();
                let hinge = reading.hinge_line();
                let o = reading.vertex();
                // A crease on the hinge's line from the vertex, joining the
                // upper wall or the lower one to paper outside the flap: the
                // lower folded over it, the upper folded or flat.
                let held = |upper: bool| {
                    (0..creases.len()).any(|k| {
                        let incident = &topology.crease_faces[k];
                        let ends = creases[k].vertices.map(|v| images[v.index()]);
                        let holds = match creases[k].kind {
                            CreaseKind::Border => false,
                            CreaseKind::Flat(_) => upper,
                            CreaseKind::Folded(_) => true,
                        };
                        holds
                            && ends.iter().all(|&p| hinge.distance_to_point(p) <= TOL)
                            && ends.iter().any(|p| (p[0] - o[0]).hypot(p[1] - o[1]) <= TOL)
                            && incident.iter().any(|&f| walls[f] == Some(upper))
                            && incident.iter().any(|&f| walls[f].is_none())
                    })
                };
                if !held(true) || !held(false) {
                    return None;
                }
                self.squash_checked(vec![reading], direction).ok()
            })
            .collect()
    }
}
