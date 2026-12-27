//! What a search for folds works toward: where a pattern has the paper, and
//! what is known of how its layers lie.

use std::collections::{BTreeSet, HashMap};

use super::change::{Change, FlatPaper};
use super::moving::STILL;
use crate::complete::{FixedKind, FixedPair};
use crate::pattern::{EdgeId, FaceId, Letter};
use crate::state::State;
use crate::unordered::Unordered;

/// Whether one face lies over another that it overlaps, both by position.
type Over<'a> = dyn Fn(usize, usize) -> Option<bool> + 'a;

/// See the module docs.
pub(super) struct Aim<'a> {
    pub(super) paper: FlatPaper<'a>,
    /// Two of its faces that are known to lie on one another, by position,
    /// the upper first: what no fold may leave the other way.
    known: Vec<[usize; 2]>,
    /// How its layers lie as well as can be told, for what `known` leaves
    /// out: asked only where that settles nothing.
    guess: Box<Over<'a>>,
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
        guess: impl Fn(usize, usize) -> Option<bool> + 'a,
    ) -> Aim<'a> {
        Aim {
            paper,
            known,
            guess: Box::new(guess),
        }
    }

    /// Whether face `f` lies over face `g`, as well as can be told; None when
    /// they do not overlap.
    pub(super) fn over(&self, f: usize, g: usize) -> Option<bool> {
        (self.guess)(f, g)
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
                // A valley's front-up face lies below the other, a mountain's
                // above ([`crate::complete::letter_seeds`]).
                let over =
                    (letter == Letter::Valley) == state.geometry().isometries[body].front_up();
                turned.lands_over.insert(faces[moved].id, over);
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
        let on = |upper: usize, lower: usize| FixedPair {
            upper: faces[upper].id,
            lower: faces[lower].id,
            kind: FixedKind::Seed,
        };
        let letters = change.seams.iter().filter_map(|seam| {
            let letter = seam.now.letter().filter(|_| seam.was.is_folded())?;
            let [f, g] = seam.panels.map(|k| change.panels[k].was);
            // A valley's front-up face lies below the other, a mountain's
            // above ([`crate::complete::letter_seeds`]).
            Some(match (letter, paper.place(f).front_up()) {
                (Letter::Valley, true) | (Letter::Mountain, false) => on(g, f),
                (Letter::Valley, false) | (Letter::Mountain, true) => on(f, g),
            })
        });
        let known = self.moved_alike(&change).map(|(_, upper, lower)| {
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
    /// other way in paper that has already come to its place: the number of
    /// each.
    pub(super) fn denied(&self, state: &State, change: &Change) -> BTreeSet<usize> {
        let faces = state.faces();
        let is_denied = |&(_, upper, lower): &(usize, usize, usize)| {
            let [upper, lower] = [upper, lower].map(|k| faces[change.panels[k].was].id);
            state.order().above(upper, lower) == Some(false)
        };
        self.moved_alike(change)
            .filter(|&(_, upper, _)| change.panels[upper].motion == STILL)
            .filter(is_denied)
            .map(|(number, _, _)| number)
            .collect()
    }

    /// The panels of each of `known`'s two faces that `change` moves the same
    /// way, or not at all: which it is, the upper and the lower.
    fn moved_alike<'c>(
        &'c self,
        change: &'c Change,
    ) -> impl Iterator<Item = (usize, usize, usize)> + 'c {
        let count = change.panels.iter().map(|panel| panel.now + 1).max();
        let mut within: Vec<Vec<usize>> = vec![Vec::new(); count.unwrap_or(0)];
        for (k, panel) in change.panels.iter().enumerate() {
            within[panel.now].push(k);
        }
        self.known
            .iter()
            .enumerate()
            .flat_map(move |(number, &[upper, lower])| {
                let [uppers, lowers] =
                    [upper, lower].map(|face| within.get(face).cloned().unwrap_or_default());
                uppers.into_iter().flat_map(move |u| {
                    let lowers = lowers.clone();
                    lowers.into_iter().map(move |l| (number, u, l))
                })
            })
            .filter(|&(_, u, l)| change.panels[u].motion == change.panels[l].motion)
    }
}
