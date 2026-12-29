//! A precrease through chosen layers: a fold and unfold of only the layers
//! its seed chooses, and of those the paper joins to them on the line.
//!
//! A precrease ([`State::precrease`]) folds its seed with the fold's closure
//! and back, so it creases every layer joined to the seed anywhere on the
//! moving side — round a flap's tip, across a cover — whatever the seed. Here
//! only the line holds the paper: it bends everywhere else, so a join the
//! crease never reaches drags nothing in, and a layer over the chosen ones is
//! lifted out of the way and laid back.
//!
//! # The rule
//!
//! The precrease creases a set S of the faces the line crosses within the
//! extent (the *crossed* faces), each along its chord, and changes nothing
//! else. S is the faces the seed chooses, closed under *joined on the line*:
//!
//! - **across a crease the line crosses** inside the extent: a folded edge
//!   where one layer turns into another, or a flat crease inside one layer;
//! - **at a vertex on the line** inside the extent, between crossed faces
//!   whose moving parts meet there, through the creases that leave the
//!   vertex on the moving side and the uncrossed faces between them.
//!
//! Why. Fold S's moving pieces over the line and back: each face of S splits
//! into a piece that turns and one that stays, and a face outside S stays
//! whole. Paper can bend along a stretch, never at a point of the line, so
//! two pieces meeting at a point of the line across a crease that leaves it
//! turn together. A crease the line crosses puts its two faces' moving
//! pieces side by side along its moving half: both turn or neither does.
//! Round a vertex on the line, the pieces between two crossed faces on the
//! moving side are one run that turns together, so the crossed faces at its
//! ends are both in S or both out; a run on the stationary side stays,
//! whatever S is; and a crease along the line is a hinge the run may turn
//! about, so it ends a run. That is all a vertex asks for its folded state
//! to be flat again, so the closure is always creasable: choosing is refused
//! for needing more layers than were chosen only under
//! [`ClosurePolicy::Refuse`] (`layers_joined`), never as impossible.
//!
//! Creases already along the line keep their letters, but for a layer the
//! line crosses nowhere within the extent and runs along a flat crease of
//! there: a layer *creased along* the line already. Chosen, it turns about
//! that crease and back, as the precrease that carries its seed turns it
//! ([`State::precrease`]): the crease takes the letter the fold leaves, and
//! nothing splits. Such a layer is a group of its own: the joins above run
//! through crossed faces only. A layer the line only runs along a folded or
//! raw edge of is not one it can crease.
//!
//! # The seed
//!
//! The seed names layers, not flaps: for each face it names, the display
//! layer that face lies on (faces joined across flat creases: one flat piece
//! of paper), through that layer's crossed faces, or a layer creased along
//! the line already. A flaps seed's points name the layers they lie on, a
//! depth seed the top layers at its point (the bottom ones for a mountain),
//! `all` every layer it can crease. A point on a layer the line neither
//! crosses nor is creased along within the extent is refused
//! (`layer_not_crossed`), and so is a choice that would change nothing:
//! only layers creased along the line already, with the letter the fold
//! leaves (`already_creased`).
//!
//! # Landing
//!
//! The whole line splits S along it in place, through the scoring every fold
//! shares; no face turns. Each chord is a flat crease remembering the letter
//! the fold would leave on it — valley iff the fold turns the face's front
//! toward itself, as a partial precrease's mark — and the order is carried
//! pair by pair; a chosen layer creased along the line already has that
//! letter put on its crease there. With an extent, S and those creases get
//! crease marks within it ([`super::partial`]) and nothing splits.

use std::collections::{BTreeMap, BTreeSet};

use oristudio_geometry::{Line, convex};
use oristudio_layer_order::{LayerOrder, LayerOrderBuilder};
use serde::Serialize;

use crate::crease_marks::{self, Extent};
use crate::fold::apply::Landed;
use crate::fold::closure::{MovingSide, moving_side, resolve_seed, witness};
use crate::fold::line::{Axis, Classified, classify_for_selection};
use crate::fold::partial::{extent_along, letter_left, marks_within};
use crate::fold::score::{self, Piece};
use crate::fold::section::{DepthChoice, clip_line, flat_components};
use crate::fold::{ClosurePolicy, FoldAnalysis, FoldReport, Folded, PlainFold, ResolvedSeed, Seed};
use crate::numerics::TOL;
use crate::pattern::{CreaseKind, EdgeId, FaceId, Letter};
use crate::refusal::{Fix, FoldRefusal, Refused};
use crate::state::{Geometry, State, StateParts, Topology, sort_top_first};
use crate::view::Direction;

type Point = [f64; 2];

impl State {
    /// A precrease of `extent` of its line ([`Extent::Whole`] for all of it)
    /// through the layers `op`'s seed chooses (see the module docs): the
    /// whole line splits them and leaves flat creases, part of it leaves
    /// crease marks. The layers the line joins to them are creased too and
    /// reported as added, or refused under [`ClosurePolicy::Refuse`]. The
    /// placement is not read: a precrease lands nothing.
    pub fn precrease_chosen(&self, op: &PlainFold, extent: &Extent) -> Result<Folded, Refused> {
        let on = OnLine::new(self, op, extent)?;
        let seed_faces = on.seed_faces(self, &op.seed)?;
        let chosen = on.chosen(&op.seed, &seed_faces)?;
        let creased = on.closure(&chosen.faces);
        let joined: Vec<usize> = (0..creased.len())
            .filter(|&f| creased[f] && !chosen.faces.contains(&f))
            .collect();
        if op.closure == ClosurePolicy::Refuse && !joined.is_empty() {
            return Err(Refused {
                refusal: FoldRefusal::LayersJoined {
                    faces: joined.iter().map(|&f| self.faces()[f].id).collect(),
                },
                fixes: vec![Fix::IncludeLayers {
                    at: on.layer_witnesses(self, &joined),
                }],
            });
        }
        if let Some(refused) = on.classified.refusal_for(
            self.faces()
                .iter()
                .zip(&creased)
                .filter(|(_, c)| **c)
                .flat_map(|(face, _)| face.ring.iter().copied()),
        ) {
            return Err(refused);
        }
        let recreased = on.recreased(self, &chosen.along);
        if changes_nothing(self, &creased, &recreased) {
            return Err(FoldRefusal::AlreadyCreased.into());
        }
        let analysis = on.analysis(self, &chosen.faces, &creased, &recreased);
        let step = self.step() + 1;
        if extent.is_whole() {
            let split = Split {
                faces: &creased,
                recreased: &recreased,
                turned: &on.turned(self, &recreased),
            };
            let (state, landed) = land_split(self, &on.classified, &split, on.direction, step)
                .map_err(Refused::from)?;
            return Ok(Folded {
                state,
                report: FoldReport {
                    analysis,
                    moving_faces: landed.moving_faces,
                    created: landed.created,
                    unfolded: landed.unfolded,
                    refolded: landed.refolded,
                    split: landed.split,
                },
                extent: None,
            });
        }
        // A layer creased along the line already turns about its crease, which
        // takes marks where it is a hinge: one face turns, the other stays.
        let marks = marks_within(
            self,
            &on.classified.classes,
            on.direction,
            &creased,
            Some(&on.turned(self, &recreased)),
            &on.line,
            on.span,
            step,
        )?;
        self.marked(marks, analysis, &on.line, on.span, step)
    }

    /// The distinct sets a precrease of `extent` of `op`'s line through the
    /// top 1, 2, … layers at the sheet point `at` (the bottom ones for a
    /// mountain) creases, each with the depths that give it, fewest layers
    /// first: [`State::depth_choices`] for [`State::precrease_chosen`]. A
    /// depth whose layers the line neither crosses there nor creases anew
    /// gives nothing yet; the closure always includes what it adds. `op`'s
    /// seed is replaced.
    pub fn chosen_depth_choices(
        &self,
        op: &PlainFold,
        extent: &Extent,
        at: Point,
    ) -> Result<Vec<DepthChoice>, Refused> {
        let on = OnLine::new(self, op, extent)?;
        let face = self
            .face_at(at)
            .and_then(|id| self.face_position(id))
            .ok_or(FoldRefusal::WitnessNotInFace { point: at })?;
        let geometry = self.geometry();
        let image = geometry.isometries[face].apply(at);
        if on.classified.axis.distance(image) <= TOL {
            return Err(FoldRefusal::SeedNotOnMovingSide { point: at }.into());
        }
        // The layers at the point on the moving side, as a depth seed reads
        // them: top first in the model frame, from the bottom for a mountain.
        let ids: Vec<FaceId> = geometry
            .images
            .iter()
            .zip(&on.side.pieces)
            .enumerate()
            .filter(|(_, (polygon, piece))| {
                piece.is_some() && convex::contains_point(polygon, image, TOL)
            })
            .map(|(f, _)| self.faces()[f].id)
            .collect();
        let Some(mut stack) = sort_top_first(&ids, self.order()) else {
            return Ok(Vec::new());
        };
        if on.direction == Direction::Mountain {
            stack.reverse();
        }
        let mut chosen = Chosen::default();
        let mut choices: Vec<DepthChoice> = Vec::new();
        for (k, id) in stack.into_iter().enumerate() {
            let layers = k + 1;
            let Some(f) = self.face_position(id) else {
                break;
            };
            on.choose_layer(f, &mut chosen);
            let creased = on.closure(&chosen.faces);
            let recreased = on.recreased(self, &chosen.along);
            if changes_nothing(self, &creased, &recreased) {
                continue;
            }
            let analysis = on.analysis(self, &chosen.faces, &creased, &recreased);
            match choices.last_mut() {
                Some(choice) if choice.moving == analysis.moving => choice.through = layers,
                _ => choices.push(DepthChoice {
                    layers,
                    through: layers,
                    moving: analysis.moving,
                    picked: analysis.picked,
                    added: analysis.added,
                }),
            }
        }
        Ok(choices)
    }
}

/// Faces a precrease through chosen layers can only crease together: a class
/// of the faces the line crosses within the extent, joined on the line, or
/// a layer creased along the line already, by the faces that turn about its
/// crease there ([`State::chosen_layer_groups`]).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LayerGroup {
    /// Ascending.
    pub faces: Vec<FaceId>,
    /// The folded edges that join their layers: creases between two layers
    /// that the line crosses, or that leave a vertex on the line on the
    /// moving side between them. None for a group within one layer, its
    /// faces joined across flat creases only.
    pub joins: Vec<EdgeId>,
}

impl State {
    /// The faces a precrease of `extent` of `op`'s line through chosen layers
    /// can only crease together (see the module docs), every class of them:
    /// what choosing any one of them creases. `op`'s seed is not read.
    pub fn chosen_layer_groups(
        &self,
        op: &PlainFold,
        extent: &Extent,
    ) -> Result<Vec<LayerGroup>, Refused> {
        Ok(OnLine::new(self, op, extent)?.groups(self))
    }
}

/// The line, the faces it crosses within the extent and how they join on it,
/// before any seed.
struct OnLine {
    classified: Classified,
    /// The fold's direction in the model frame.
    direction: Direction,
    side: MovingSide,
    /// The snapped line, and the extent as an interval of its parameter.
    line: Line,
    span: [f64; 2],
    /// Per face position: the line crosses it within the extent.
    crossed: Vec<bool>,
    /// The flat creases along the line within the extent of the layers it
    /// crosses nowhere there, by position: what a layer creased along the
    /// line already turns about.
    hinges: Vec<usize>,
    /// Per face position: its layer is creased along the line already, on a
    /// crease of `hinges`.
    along: Vec<bool>,
    /// The faces joined on the line, and the creases that join them.
    joins: Joins,
    /// Per face position, its display layer (the cross-section's rows).
    layers: Vec<usize>,
}

/// What a seed chooses: the crossed faces of its layers, and its layers
/// creased along the line already (display layers, as [`OnLine::layers`]
/// numbers them).
#[derive(Debug, Default)]
struct Chosen {
    faces: BTreeSet<usize>,
    along: BTreeSet<usize>,
}

impl Chosen {
    fn is_empty(&self) -> bool {
        self.faces.is_empty() && self.along.is_empty()
    }
}

impl OnLine {
    fn new(state: &State, op: &PlainFold, extent: &Extent) -> Result<OnLine, Refused> {
        let classified = classify_for_selection(
            &state.geometry().vertex_images,
            Axis::new(&op.line, op.side),
        )?;
        let direction = state.view().model_direction(op.direction);
        let side = moving_side(state, &classified)?;
        let (line, _) = classified.axis.line_and_side();
        let span = if extent.is_whole() {
            [f64::NEG_INFINITY, f64::INFINITY]
        } else {
            extent_along(state, &line, extent)?
        };
        let crossed = crossed(state, &classified, &line, span);
        let joins = joins(state, &classified, &line, span, &crossed);
        // The cross-section's rows, so a row's witness names its layer.
        let layers = flat_components(state);
        let hinges = hinges(state, &classified, &line, span, &crossed, &layers);
        let crease_faces = &state.topology().crease_faces;
        let creased_along: BTreeSet<usize> = hinges
            .iter()
            .filter_map(|&k| crease_faces[k].first().map(|&f| layers[f]))
            .collect();
        let along = layers
            .iter()
            .map(|layer| creased_along.contains(layer))
            .collect();
        Ok(OnLine {
            classified,
            direction,
            side,
            line,
            span,
            crossed,
            hinges,
            along,
            joins,
            layers,
        })
    }

    /// The seed's face positions, as a fold's seed resolves (on the moving
    /// side).
    fn seed_faces(&self, state: &State, seed: &Seed) -> Result<Vec<usize>, Refused> {
        resolve_seed(
            state,
            &self.side.pieces,
            self.direction,
            &ResolvedSeed::from(seed),
            &self.classified.axis,
        )
    }

    /// Choose the display layer face `f` lies on: its crossed faces, or the
    /// layer when it is creased along the line already. False when the line
    /// neither crosses it within the extent nor is creased along it there.
    fn choose_layer(&self, f: usize, chosen: &mut Chosen) -> bool {
        let layer = self.layers[f];
        let crossed: Vec<usize> = (0..self.crossed.len())
            .filter(|&g| self.crossed[g] && self.layers[g] == layer)
            .collect();
        if !crossed.is_empty() {
            chosen.faces.extend(crossed);
        } else if self.along[f] {
            chosen.along.insert(layer);
        } else {
            return false;
        }
        true
    }

    /// What the seed chooses: each named face's layer. Refused for a point
    /// on a layer the line neither crosses there nor is creased along, or a
    /// seed of every layer where it can crease none.
    fn chosen(&self, seed: &Seed, seed_faces: &[usize]) -> Result<Chosen, Refused> {
        let mut chosen = Chosen::default();
        match seed {
            Seed::All => {
                chosen
                    .faces
                    .extend((0..self.crossed.len()).filter(|&f| self.crossed[f]));
                chosen.along.extend(
                    (0..self.along.len())
                        .filter(|&f| self.along[f])
                        .map(|f| self.layers[f]),
                );
                if chosen.is_empty() {
                    return Err(FoldRefusal::ExtentMissesLayers.into());
                }
            }
            Seed::Flaps { at } => {
                // One face per point, in the points' order.
                for (&f, &point) in seed_faces.iter().zip(at) {
                    if !self.choose_layer(f, &mut chosen) {
                        return Err(FoldRefusal::LayerNotCrossed { point }.into());
                    }
                }
            }
            Seed::Depth { at, .. } => {
                for &f in seed_faces {
                    self.choose_layer(f, &mut chosen);
                }
                if chosen.is_empty() {
                    return Err(FoldRefusal::LayerNotCrossed { point: *at }.into());
                }
            }
        }
        Ok(chosen)
    }

    /// The creases the layers `along` (creased along the line already) turn
    /// about, by position, each with the letter the fold leaves on it.
    fn recreased(&self, state: &State, along: &BTreeSet<usize>) -> Vec<(usize, Letter)> {
        let crease_faces = &state.topology().crease_faces;
        let isometries = &state.geometry().isometries;
        self.hinges
            .iter()
            .filter_map(|&k| {
                let &f = crease_faces[k].first()?;
                along
                    .contains(&self.layers[f])
                    .then(|| (k, letter_left(self.direction, isometries[f].front_up())))
            })
            .collect()
    }

    /// Per face position: it turns about a crease of `recreased`, the face
    /// on its moving side.
    fn turned(&self, state: &State, recreased: &[(usize, Letter)]) -> Vec<bool> {
        let crease_faces = &state.topology().crease_faces;
        let mut turned = vec![false; self.crossed.len()];
        for &(k, _) in recreased {
            for &f in &crease_faces[k] {
                if self.side.pieces[f].is_some() {
                    turned[f] = true;
                }
            }
        }
        turned
    }

    /// Per face position: creased, the chosen faces closed under joined on
    /// the line.
    fn closure(&self, chosen: &BTreeSet<usize>) -> Vec<bool> {
        let classes: BTreeSet<usize> = chosen.iter().map(|&f| self.joins.classes.find(f)).collect();
        (0..self.crossed.len())
            .map(|f| self.crossed[f] && classes.contains(&self.joins.classes.find(f)))
            .collect()
    }

    /// Every class of crossed faces joined on the line, as [`LayerGroup`]s,
    /// ordered by their least face.
    fn groups(&self, state: &State) -> Vec<LayerGroup> {
        let mut by_class: BTreeMap<usize, (Vec<FaceId>, BTreeSet<usize>)> = BTreeMap::new();
        for f in (0..self.crossed.len()).filter(|&f| self.crossed[f]) {
            by_class
                .entry(self.joins.classes.find(f))
                .or_default()
                .0
                .push(state.faces()[f].id);
        }
        // A crease between two layers is folded; one inside a layer is flat.
        let crease_faces = &state.topology().crease_faces;
        let folded =
            |k: usize| matches!(crease_faces[k][..], [f, g] if self.layers[f] != self.layers[g]);
        for &(f, k) in self.joins.by.iter().filter(|&&(_, k)| folded(k)) {
            if let Some((_, creases)) = by_class.get_mut(&self.joins.classes.find(f)) {
                creases.insert(k);
            }
        }
        let mut groups: Vec<LayerGroup> = by_class
            .into_values()
            .map(|(faces, creases)| LayerGroup {
                faces,
                joins: creases.into_iter().map(|k| state.creases()[k].id).collect(),
            })
            .collect();
        // A layer creased along the line already, alone: the faces that turn
        // about its crease there.
        let mut along: BTreeMap<usize, BTreeSet<FaceId>> = BTreeMap::new();
        for &k in &self.hinges {
            for &f in &crease_faces[k] {
                if self.side.pieces[f].is_some() {
                    along
                        .entry(self.layers[f])
                        .or_default()
                        .insert(state.faces()[f].id);
                }
            }
        }
        groups.extend(along.into_values().map(|faces| LayerGroup {
            faces: faces.into_iter().collect(),
            joins: Vec::new(),
        }));
        groups.sort_by_key(|group| group.faces.first().copied());
        groups
    }

    /// One sheet point on each display layer of `faces` (positions), in the
    /// order their first faces come: where a seed names it.
    fn layer_witnesses(&self, state: &State, faces: &[usize]) -> Vec<Point> {
        let mut seen = BTreeSet::new();
        faces
            .iter()
            .filter(|&&f| seen.insert(self.layers[f]))
            .map(|&f| witness(state, f, &self.side.pieces, &self.classified.axis))
            .collect()
    }

    /// What the precrease creases, as a fold's analysis reports it: the line
    /// and side, the moving side's flaps, the flaps of the chosen faces
    /// (`picked`) and of the ones joined to them beyond those (`added`), and
    /// the creased faces (`moving`): the faces the line splits, and those
    /// that turn about a crease of `recreased`.
    fn analysis(
        &self,
        state: &State,
        chosen: &BTreeSet<usize>,
        creased: &[bool],
        recreased: &[(usize, Letter)],
    ) -> FoldAnalysis {
        let flaps_of = |faces: &mut dyn Iterator<Item = usize>| -> Vec<usize> {
            let mut flaps: Vec<usize> = faces.filter_map(|f| self.side.flap_of[f]).collect();
            flaps.sort_unstable();
            flaps.dedup();
            flaps
        };
        let turned = self.turned(state, recreased);
        let picked = flaps_of(
            &mut chosen
                .iter()
                .copied()
                .chain((0..turned.len()).filter(|&f| turned[f])),
        );
        let added: Vec<usize> = flaps_of(&mut (0..creased.len()).filter(|&f| creased[f]))
            .into_iter()
            .filter(|flap| picked.binary_search(flap).is_err())
            .collect();
        let (line, side) = self.classified.axis.line_and_side();
        FoldAnalysis {
            line,
            side,
            snap: self.classified.snap,
            direction: self.direction,
            flaps: self.side.flaps.clone(),
            picked,
            added,
            moving: state
                .faces()
                .iter()
                .enumerate()
                .filter(|&(f, _)| creased[f] || turned[f])
                .map(|(_, face)| face.id)
                .collect(),
        }
    }
}

/// Whether creasing the faces `creased` marks and putting their letters on
/// the creases of `recreased` changes nothing: no face splits, and each of
/// those creases has its letter already.
fn changes_nothing(state: &State, creased: &[bool], recreased: &[(usize, Letter)]) -> bool {
    !creased.contains(&true)
        && recreased
            .iter()
            .all(|&(k, letter)| state.creases()[k].kind == CreaseKind::Flat(letter))
}

/// Per face position: the line crosses it — a vertex on either side — along
/// more than the tolerance within `[t0, t1]` of `line`.
pub(super) fn crossed(
    state: &State,
    classified: &Classified,
    line: &Line,
    [t0, t1]: [f64; 2],
) -> Vec<bool> {
    let geometry = state.geometry();
    let classes = &classified.classes;
    let (origin, along) = (line.foot(), line.direction());
    state
        .faces()
        .iter()
        .enumerate()
        .map(|(f, face)| {
            let side = |class: i8| face.ring.iter().any(|v| classes[v.index()] == class);
            side(1)
                && side(-1)
                && clip_line(&geometry.images[f], origin, along, 0.0)
                    .is_some_and(|[lo, hi]| hi.min(t1) - lo.max(t0) > TOL)
        })
        .collect()
}

/// The flat creases along `line` within `[t0, t1]` — both ends on it, along
/// more than the tolerance there — of the display layers (`layers`) with no
/// crossed face, by position: the creases layers creased along the line
/// already turn about.
fn hinges(
    state: &State,
    classified: &Classified,
    line: &Line,
    [t0, t1]: [f64; 2],
    crossed: &[bool],
    layers: &[usize],
) -> Vec<usize> {
    let images = &state.geometry().vertex_images;
    let crease_faces = &state.topology().crease_faces;
    let classes = &classified.classes;
    let crossed_layers: BTreeSet<usize> = (0..crossed.len())
        .filter(|&f| crossed[f])
        .map(|f| layers[f])
        .collect();
    state
        .creases()
        .iter()
        .enumerate()
        .filter(|&(k, crease)| {
            let [a, b] = crease.vertices.map(|v| v.index());
            let [lo, hi] = {
                let (p, q) = (line.parameter(images[a]), line.parameter(images[b]));
                [p.min(q), p.max(q)]
            };
            matches!(crease.kind, CreaseKind::Flat(_))
                && classes[a] == 0
                && classes[b] == 0
                && hi.min(t1) - lo.max(t0) > TOL
                && matches!(crease_faces[k][..], [f, _] if !crossed_layers.contains(&layers[f]))
        })
        .map(|(k, _)| k)
        .collect()
}

/// The crossed faces joined on the line within `[t0, t1]` (see the module
/// docs), as a partition of face positions.
fn joins(
    state: &State,
    classified: &Classified,
    line: &Line,
    [t0, t1]: [f64; 2],
    crossed: &[bool],
) -> Joins {
    let geometry = state.geometry();
    let topology = state.topology();
    let images = &geometry.vertex_images;
    let classes = &classified.classes;
    let distances = &classified.distances;
    let inside = |p: Point| {
        let t = line.parameter(p);
        t >= t0 - TOL && t <= t1 + TOL
    };
    let mut joins = Joins {
        classes: Partition::new(crossed.len()),
        by: Vec::new(),
    };
    // Per vertex on the line inside the extent, the creases that leave it on
    // the moving side, each with its two faces.
    let mut leaving: BTreeMap<usize, Vec<(usize, [usize; 2])>> = BTreeMap::new();
    for (k, crease) in state.creases().iter().enumerate() {
        let [f, g] = match topology.crease_faces[k][..] {
            [f, g] => [f, g],
            _ => continue,
        };
        let [a, b] = crease.vertices.map(|v| v.index());
        match (classes[a], classes[b]) {
            // Across a crease the line crosses.
            (1, -1) | (-1, 1) => {
                let u = distances[a] / (distances[a] - distances[b]);
                let (p, q) = (images[a], images[b]);
                let at = [p[0] + u * (q[0] - p[0]), p[1] + u * (q[1] - p[1])];
                if crossed[f] && crossed[g] && inside(at) {
                    joins.classes.union(f, g);
                    joins.by.push((f, k));
                }
            }
            (0, 1) if inside(images[a]) => leaving.entry(a).or_default().push((k, [f, g])),
            (1, 0) if inside(images[b]) => leaving.entry(b).or_default().push((k, [f, g])),
            _ => {}
        }
    }
    // Round each vertex, the runs on the moving side: the faces the creases
    // leaving it there link, crossed or not; every crossed face of one run
    // joins the others, through the run's creases.
    for creases in leaving.values() {
        let mut faces: Vec<usize> = creases.iter().flat_map(|(_, pair)| *pair).collect();
        faces.sort_unstable();
        faces.dedup();
        let at = |f: usize| faces.binary_search(&f).unwrap_or(0);
        let mut runs = Partition::new(faces.len());
        for &(_, [f, g]) in creases {
            runs.union(at(f), at(g));
        }
        let mut first: BTreeMap<usize, usize> = BTreeMap::new();
        let mut joining: BTreeSet<usize> = BTreeSet::new();
        for (i, &f) in faces.iter().enumerate() {
            if !crossed[f] {
                continue;
            }
            match first.get(&runs.find(i)) {
                Some(&g) => {
                    joins.classes.union(f, g);
                    joining.insert(runs.find(i));
                }
                None => {
                    first.insert(runs.find(i), f);
                }
            }
        }
        for &(k, [f, _]) in creases {
            let run = runs.find(at(f));
            if let (true, Some(&g)) = (joining.contains(&run), first.get(&run)) {
                joins.by.push((g, k));
            }
        }
    }
    joins
}

/// The crossed faces joined on the line, and what joins them.
struct Joins {
    /// Union-find over face positions.
    classes: Partition,
    /// Each crease that joins faces on the line (by position), with a face of
    /// the class it joins: one the line crosses, or one at the vertex where
    /// a run of creases on the moving side joins two.
    by: Vec<(usize, usize)>,
}

/// What a precrease through chosen layers does to the paper along the whole
/// line: the faces it splits, and the creases along the line it puts letters
/// on, with the faces that turn about them.
struct Split<'a> {
    /// Per face position.
    faces: &'a [bool],
    /// By crease position.
    recreased: &'a [(usize, Letter)],
    /// Per face position.
    turned: &'a [bool],
}

/// Split the faces `split` marks along the classified line in place, as step
/// `step`, and put their letters on the creases it names: no face turns, and
/// each chord is a flat crease remembering the letter a fold in `direction`
/// (the model frame's) leaves on it.
fn land_split(
    state: &State,
    classified: &Classified,
    split: &Split,
    direction: Direction,
    step: u32,
) -> Result<(State, Landed), FoldRefusal> {
    let parts = state.parts();
    let geometry = state.geometry();
    let scored = score::score(
        parts.pattern(),
        state.topology(),
        &classified.classes,
        &classified.distances,
        split.faces,
        step,
        state.next_ids(),
    )?;
    let chords_from = scored.chords_from();
    let score::Scored {
        vertices,
        faces,
        child_of,
        creases,
        created,
        split: count,
    } = scored;
    let unknown_root = FoldRefusal::UnknownRoot { face: parts.root };
    let r = state
        .face_position(parts.root)
        .ok_or_else(|| unknown_root.clone())?;
    let root = *child_of[r].first().ok_or(unknown_root)?;
    let marks = crease_marks::carry(&parts.marks, &vertices, &creases);
    let mut next = StateParts {
        sheet: parts.sheet.clone(),
        vertices,
        creases,
        faces: faces.iter().map(|s| s.face.clone()).collect(),
        root: faces[root].face.id,
        root_isometry: geometry.isometries[r],
        order: LayerOrder::new(),
        view: parts.view,
        step,
        marks,
    };
    let topology = Topology::build(next.pattern())?;
    for k in chords_from..next.creases.len() {
        let edge = next.creases[k].id;
        let a = *topology.crease_faces[k]
            .first()
            .ok_or(FoldRefusal::CreaseFaceCount { edge, faces: 0 })?;
        let front_up = geometry.isometries[faces[a].old].front_up();
        next.creases[k].kind = CreaseKind::Flat(letter_left(direction, front_up));
    }
    // The creases along the line that chosen layers turn about: none is cut,
    // so each keeps its id.
    let letters: BTreeMap<EdgeId, Letter> = split
        .recreased
        .iter()
        .map(|&(k, letter)| (state.creases()[k].id, letter))
        .collect();
    for crease in &mut next.creases {
        if let Some(&letter) = letters.get(&crease.id) {
            crease.kind = CreaseKind::Flat(letter);
        }
    }
    // Nothing turned: every face keeps its old face's isometry.
    let landed_geometry = Geometry::derive(&next, &topology, root, TOL)?;
    for (a, scored) in faces.iter().enumerate() {
        let old = geometry.isometries[scored.old];
        let points = scored.face.ring.iter().map(|v| next.vertices[v.index()]);
        let residual = landed_geometry.isometries[a].distance_on(&old, points);
        if residual > TOL || residual.is_nan() {
            return Err(FoldRefusal::PredictionMismatch {
                face: scored.face.id,
                residual,
            });
        }
    }
    next.order = carried(state, &child_of, &next, &landed_geometry)?;
    let touched: BTreeSet<FaceId> = faces
        .iter()
        .filter(|s| split.faces[s.old])
        .map(|s| s.face.id)
        .collect();
    let moving_faces: Vec<FaceId> = faces
        .iter()
        .filter(|s| s.piece == Piece::Positive || (s.piece == Piece::Whole && split.turned[s.old]))
        .map(|s| s.face.id)
        .collect();
    let landed = State::make_after(next, state, &touched)?;
    Ok((
        landed,
        Landed {
            moving_faces,
            created,
            unfolded: Vec::new(),
            refolded: Vec::new(),
            split: count,
        },
    ))
}

/// The order of a state split in place: each pair of untouched faces as it
/// was, and the children of an old pair that overlap as their parents were.
fn carried(
    state: &State,
    child_of: &[Vec<usize>],
    next: &StateParts,
    geometry: &Geometry,
) -> Result<LayerOrder, FoldRefusal> {
    let planes: Vec<Vec<convex::HalfPlane>> = geometry
        .images
        .iter()
        .map(|image| convex::edge_planes(image))
        .collect();
    let overlap = |a: usize, b: usize| {
        convex::boxes_overlap(&geometry.boxes[a], &geometry.boxes[b], 0.0)
            && convex::overlaps_with_planes(
                &geometry.images[a],
                &planes[a],
                &geometry.images[b],
                &planes[b],
                TOL,
            )
    };
    let mut order = LayerOrderBuilder::with_capacity(state.order().len());
    for (pair, lo_above) in state.order().pairs() {
        let Some(lo_above) = lo_above else {
            continue;
        };
        let (Some(f), Some(g)) = (
            state.face_position(pair.lo()),
            state.face_position(pair.hi()),
        ) else {
            continue;
        };
        let whole = child_of[f].len() == 1 && child_of[g].len() == 1;
        for &a in &child_of[f] {
            for &b in &child_of[g] {
                if !whole && !overlap(a, b) {
                    continue;
                }
                let (upper, lower) = if lo_above { (a, b) } else { (b, a) };
                order
                    .set_above(next.faces[upper].id, next.faces[lower].id)
                    .map_err(|_| FoldRefusal::DuplicateId {
                        what: "face",
                        id: next.faces[upper].id.0,
                    })?;
            }
        }
    }
    Ok(order.build())
}

/// A union-find over `0..n`, with path halving.
#[derive(Debug, Clone)]
struct Partition {
    parent: Vec<usize>,
}

impl Partition {
    fn new(n: usize) -> Partition {
        Partition {
            parent: (0..n).collect(),
        }
    }

    fn find(&self, mut x: usize) -> usize {
        while self.parent[x] != x {
            x = self.parent[x];
        }
        x
    }

    fn union(&mut self, a: usize, b: usize) {
        let (a, b) = (self.root(a), self.root(b));
        if a != b {
            self.parent[a.max(b)] = a.min(b);
        }
    }

    fn root(&mut self, mut x: usize) -> usize {
        while self.parent[x] != x {
            self.parent[x] = self.parent[self.parent[x]];
            x = self.parent[x];
        }
        x
    }
}
