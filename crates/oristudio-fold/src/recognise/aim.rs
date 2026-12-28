//! What a search for folds works toward: where a pattern has the paper, and
//! what is known of how its layers lie.

use std::cell::OnceCell;
use std::collections::HashMap;

use oristudio_geometry::convex;

use super::change::{Change, FlatPaper, Point};
use super::layers::{self, Beyond};
use super::moving::STILL;
use crate::complete::{FixedPair, lettered};
use crate::pattern::{EdgeId, FaceId};
use crate::state::State;
use crate::unordered::Unordered;

/// See the module docs.
pub(super) struct Aim<'a> {
    pub(super) paper: FlatPaper<'a>,
    /// Two of its faces that are known to lie on one another, by position,
    /// the upper first: what no fold may leave the other way.
    known: Vec<[usize; 2]>,
    /// How its layers lie as well as can be told, for what `known` leaves
    /// out: worked out only where that settles nothing.
    guess: Box<dyn Fn() -> Option<Beyond> + 'a>,
    guessed: OnceCell<Beyond>,
}

/// What shows of paper that is turned over once. What is turned over twice
/// lies as it did, and says nothing.
#[derive(Debug, Default)]
pub(super) struct TurnedOver {
    /// Its folded creases, and whether each is folded the other way then.
    pub(super) round: HashMap<EdgeId, bool>,
    /// Its faces that hang on paper that stays, and whether each comes to lie
    /// over that paper.
    pub(super) lands_over: HashMap<FaceId, bool>,
}

impl<'a> Aim<'a> {
    pub(super) fn new(
        paper: FlatPaper<'a>,
        known: Vec<[usize; 2]>,
        layered: impl Fn() -> Option<&'a State> + 'a,
    ) -> Aim<'a> {
        Aim {
            paper,
            known,
            guess: Box::new(move || layered().map(layers::beyond_each)),
            guessed: OnceCell::new(),
        }
    }

    /// The faces that lie over face `f`, or those under it, as well as can be
    /// told: by position, and in order of it.
    pub(super) fn beyond(&self, f: usize, over: bool) -> &[usize] {
        let guessed = self
            .guessed
            .get_or_init(|| (self.guess)().unwrap_or_default());
        guessed
            .get(f)
            .map_or(&[], |faces| &faces[usize::from(over)])
    }

    /// The change that is left from `paper`. None for another sheet.
    pub(super) fn change_from(&self, paper: &FlatPaper<'_>) -> Option<Change> {
        Change::between(paper, &self.paper)
    }

    /// What shows of `state`'s paper that is turned over once on its way here.
    pub(super) fn turned_over(&self, state: &State) -> TurnedOver {
        let mut turned = TurnedOver::default();
        let Some(change) = self.change_from(&FlatPaper::of_state(state)) else {
            return turned;
        };
        let faces = state.faces();
        let mut between: HashMap<[usize; 2], bool> = HashMap::new();
        for seam in &change.seams {
            let panels = seam.panels.map(|k| &change.panels[k]);
            let once = panels.map(|p| !change.motions[p.motion].front_up());
            let stays = panels.map(|p| p.motion == STILL);
            let [f, g] = panels.map(|panel| panel.was);
            if once == [true, true] && seam.was.is_folded() {
                *between.entry([f.min(g), f.max(g)]).or_default() |= seam.turns_round();
            }
            let hangs = match (once, stays) {
                ([true, false], [false, true]) => Some((f, g)),
                ([false, true], [true, false]) => Some((g, f)),
                _ => None,
            };
            if let (Some((moved, body)), Some(letter)) = (hangs, seam.now.letter()) {
                let front_up = state.geometry().isometries[body].front_up();
                let [upper, _] = lettered(letter, [body, moved], front_up);
                turned.lands_over.insert(faces[moved].id, upper == moved);
            }
        }
        for (crease, faces) in state.creases().iter().zip(&state.topology().crease_faces) {
            if let &[f, g] = faces.as_slice()
                && let Some(&round) = between.get(&[f.min(g), f.max(g)])
            {
                turned.round.insert(crease.id, round);
            }
        }
        turned
    }

    /// How the layers of `landing`, a fold's paper with its order still to be
    /// chosen, had better lie: by the letters its creases have here, and as
    /// `known` has two of its faces that have come to lie as they do here.
    pub(super) fn wanted(&self, landing: &Unordered) -> Vec<FixedPair> {
        let Some(paper) = FlatPaper::of_pattern(landing) else {
            return Vec::new();
        };
        let Some(change) = self.change_from(&paper) else {
            return Vec::new();
        };
        let faces = &landing.parts().faces;
        let on = |upper: usize, lower: usize| layers::on(faces[upper].id, faces[lower].id);
        let letters = change.seams.iter().filter_map(|seam| {
            let letter = seam.now.letter().filter(|_| seam.was.is_folded())?;
            let [f, g] = seam.panels.map(|k| change.panels[k].was);
            let [upper, lower] = lettered(letter, [f, g], paper.place(f).front_up());
            Some(on(upper, lower))
        });
        let known = self.moved_alike(&change).into_iter();
        let known = known.filter(|pair| self.overlap(&change, pair));
        let known = known.map(|[upper, lower]| {
            let turned_over = !change.motions[change.panels[upper].motion].front_up();
            let [upper, lower] = [upper, lower].map(|k| change.panels[k].was);
            if turned_over {
                on(lower, upper)
            } else {
                on(upper, lower)
            }
        });
        letters
            .chain(known)
            .filter(|pair| pair.upper != pair.lower)
            .collect()
    }

    /// What is `known` that `state`, which `change` leads here from, has the
    /// other way in paper that has already come to its place: two panels of
    /// the change, the one that belongs above first.
    pub(super) fn denied(&self, state: &State, change: &Change) -> Vec<[usize; 2]> {
        let faces = state.faces();
        let is_denied = |&[upper, lower]: &[usize; 2]| {
            let [upper, lower] = [upper, lower].map(|k| faces[change.panels[k].was].id);
            state.order().above(upper, lower) == Some(false)
        };
        let mut denied = self.moved_alike(change);
        denied.retain(|&[upper, _]| change.panels[upper].motion == STILL);
        denied.retain(is_denied);
        denied.retain(|pair| self.overlap(change, pair));
        denied
    }

    /// The same by the faces of `state`, `change` being all that is left from
    /// it. None for another sheet.
    pub(super) fn denied_in(&self, state: &State) -> Option<Vec<[FaceId; 2]>> {
        let change = self.change_from(&FlatPaper::of_state(state))?;
        let face = |k: usize| state.faces()[change.panels[k].was].id;
        let denied = self.denied(state, &change).into_iter();
        Some(denied.map(|pair| pair.map(face)).collect())
    }

    /// The panels of `known`'s faces that `change` moves the same way, or not
    /// at all, the upper first.
    fn moved_alike(&self, change: &Change) -> Vec<[usize; 2]> {
        let mut within: Vec<Vec<usize>> = vec![Vec::new(); self.paper.places().len()];
        for (k, panel) in change.panels.iter().enumerate() {
            within[panel.now].push(k);
        }
        let mut alike = Vec::new();
        for &[upper, lower] in &self.known {
            for &u in &within[upper] {
                let same = |l: &&usize| change.panels[**l].motion == change.panels[u].motion;
                alike.extend(within[lower].iter().filter(same).map(|&l| [u, l]));
            }
        }
        alike
    }

    /// Whether two panels lie on one another here. Their faces can where they
    /// do not.
    fn overlap(&self, change: &Change, pair: &[usize; 2]) -> bool {
        let [p, q] = pair.map(|k| {
            let panel = &change.panels[k];
            let place = self.paper.place(panel.now);
            let ring: Vec<Point> = panel.ring.iter().map(|&p| place.apply(p)).collect();
            convex::normalize(&ring)
        });
        convex::overlaps(&p, &q)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fold::{PlainFold, Seed};
    use crate::refusal::Side;
    use crate::sheet::Sheet;
    use crate::view::{Direction, StartSide};
    use oristudio_geometry::Line;

    /// Folds made one after another on a square, each at an upright line, with
    /// the flap that has the paper at some place across the sheet.
    fn folded(folds: &[(f64, f64)]) -> State {
        let square = State::flat(Sheet::square(), StartSide::Front).expect("a square");
        folds.iter().fold(square, |state, &(line, flap)| {
            let line = Line::new([1.0, 0.0], line).expect("a line");
            let at = [flap, 0.5];
            let side = Side::of_point(&line, state.image_of(at).expect("a place"));
            let valley = PlainFold::new(line, side.expect("a side"), Direction::Valley);
            let valley = valley.with_seed(Seed::Flaps { at: vec![at] });
            state.fold(&valley).expect("a fold").state
        })
    }

    /// Two flaps whose tips meet, one over the other. One of them can cover
    /// the other in a picture where the tip that is under it here does not lie
    /// there any more: that says nothing of how the two lie here.
    #[test]
    fn paper_is_compared_where_it_lies_on_one_another() {
        let [left, right] = [(0.3, 0.1), (0.75, 0.9)];
        let state = folded(&[left, right]);
        for (goal, is_denied) in [
            (folded(&[right, left]), true),
            // The tip of the left one turned back, short of the right one.
            (folded(&[left, (0.45, 0.05), right]), false),
        ] {
            let at = |x: f64| goal.face_position(goal.face_at([x, 0.5]).expect("a face"));
            let known = vec![[0.28, 0.9].map(|x| at(x).expect("a position"))];
            let aim = Aim::new(FlatPaper::of_state(&goal), known, || None);
            let change = aim.change_from(&FlatPaper::of_state(&state));
            let denied = aim.denied(&state, &change.expect("the same sheet"));
            assert_eq!(!denied.is_empty(), is_denied);
        }
    }
}
