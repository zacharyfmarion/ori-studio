//! The folds that take a state to a pattern, found by folding.
//!
//! A step is often several folds at once: both sides brought to the middle,
//! or a flap folded and its tip turned back. So the paper that moves is taken
//! apart: joined paper is one thing, and paper that turns over one line is
//! one fold in however many flaps. Each part is asked what it could be, the
//! guess is folded, and what is left is read again.
//!
//! **A guess stands when it only helps**: less crease is left to change, none
//! that was as the pattern has it has changed, and no face that shows in the
//! pattern's picture has been covered. The last guess leaves nothing to
//! change, and no face covered that shows there: then the folds are the step.

use std::collections::BTreeSet;

use oristudio_geometry::Line;

use super::Limits;
use super::aim::Aim;
use super::change::{Change, FlatPaper, NO_LENGTH, Seam};
use super::fold::{Fold, Found};
use super::moving::{Moving, STILL};
use super::propose::{Mirror, one_fold};
use crate::numerics::MIN_FEATURE;
use crate::refusal::Side;
use crate::state::State;

/// The folds that take `state` to `aim`, in order; none when it is there. None
/// when they were not found.
///
/// What is found first can be a roundabout way: of two flaps folded over one
/// another, the upper one can be found first, and the lower one is tucked
/// under it then. So a step is told in plain folds alone where that takes no
/// more folds, and in as few of those as can be.
pub(super) fn folds(state: &State, aim: &Aim<'_>, limits: &Limits) -> Option<Vec<Found>> {
    let from = Reached::of(state, aim)?;
    let found = Search::new(aim, limits, false).step(&from, limits.folds);
    let most = match &found {
        Some(folds) if folds.iter().all(|found| is_plain(&found.fold)) => {
            folds.len().saturating_sub(1)
        }
        Some(folds) => folds.len(),
        None => limits.folds,
    };
    // One plain fold that explains it all is tried before anything else.
    let least = plain_at_least(&Moving::all(state, &from.change)).max(2);
    let mut plain = Search::new(aim, limits, true);
    (least..=most)
        .find_map(|folds| plain.step(&from, folds))
        .or(found)
}

/// The least number of plain folds that could move paper so. Paper that moves
/// alike is parted in two at most by one more of them. And one is over one
/// line, so it takes as many as there are lines where paper that holds still
/// meets paper that moves.
fn plain_at_least(moving: &Moving<'_>) -> usize {
    let parted = moving.motions.len().next_power_of_two().ilog2() as usize;
    let mut lines: Vec<Line> = Vec::new();
    for motion in 1..moving.motions.len() {
        for seam in moving.between(motion, STILL) {
            let ends = moving.ends(seam);
            let is_on = |line: &Line| {
                ends.iter()
                    .all(|&p| line.distance_to_point(p) < MIN_FEATURE)
            };
            if !lines.iter().any(is_on) {
                lines.extend(moving.line(seam));
            }
        }
    }
    parted.max(lines.len())
}

fn is_plain(fold: &Fold) -> bool {
    matches!(fold, Fold::Plain { .. })
}

struct Search<'a> {
    aim: &'a Aim<'a>,
    limits: &'a Limits,
    /// Whether plain folds are all it guesses.
    only_plain: bool,
    /// Guesses still to be folded.
    left: usize,
}

/// Paper as a search has it, and what is left to do.
struct Reached<'s> {
    state: &'s State,
    paper: FlatPaper<'s>,
    change: Change,
    /// Two of the aim's faces that it has the wrong way round.
    denied: BTreeSet<[usize; 2]>,
}

impl<'s> Reached<'s> {
    /// None for another sheet than the aim's.
    fn of(state: &'s State, aim: &Aim<'_>) -> Option<Reached<'s>> {
        let paper = FlatPaper::of_state(state);
        let change = aim.change_from(&paper)?;
        let denied = aim.denied(state, &change).into_iter();
        Some(Reached {
            denied: denied
                .map(|pair| pair.map(|k| change.panels[k].now))
                .collect(),
            state,
            paper,
            change,
        })
    }
}

impl<'a> Search<'a> {
    fn new(aim: &'a Aim<'a>, limits: &'a Limits, only_plain: bool) -> Search<'a> {
        Search {
            aim,
            limits,
            only_plain,
            left: limits.tries,
        }
    }

    /// The folds that lead on from what is reached, so many at most.
    fn step(&mut self, from: &Reached<'_>, folds: usize) -> Option<Vec<Found>> {
        if from.change.is_none() {
            return from.denied.is_empty().then(Vec::new);
        }
        if folds == 0 || from.change.motions.len() == 1 {
            return None;
        }
        let all = Moving::all(from.state, &from.change);
        if self.only_plain && folds < plain_at_least(&all) {
            return None;
        }
        let tucked_in = (!self.only_plain).then_some(self.aim);
        for guess in guesses(&all, tucked_in) {
            for fold in guess() {
                if (self.only_plain && !is_plain(&fold)) || fold.is_ruled_out(&all) {
                    continue;
                }
                if self.left == 0 || self.limits.orders.out_of_time() {
                    return None;
                }
                self.left -= 1;
                let found = self.try_one(fold, from, folds);
                if found.is_some() {
                    return found;
                }
            }
        }
        None
    }

    /// `fold` and the ones after it, when it helps and they lead to the aim.
    fn try_one(&mut self, fold: Fold, from: &Reached<'_>, folds: usize) -> Option<Vec<Found>> {
        let found = fold.land(from.state, self.aim, &self.limits.orders).ok()?;
        let reached = Reached::of(&found.state, self.aim)?;
        // A crease that was right is wrong now; or a new one is folded the
        // wrong way, which plain folds never turn round again.
        let is_spoilt = |seam: &Seam| {
            let was = from.paper.at(seam.middle());
            let is_final = self.only_plain && seam.turns_round();
            was.is_some_and(|was| was.is(seam.now) || (is_final && !was.is_folded()))
        };
        let helps = reached.change.left() < from.change.left() - NO_LENGTH
            && !reached.change.changed().any(is_spoilt)
            && reached.denied.is_subset(&from.denied);
        if !helps {
            return None;
        }
        let mut then = self.step(&reached, folds - 1)?;
        then.insert(0, found);
        Some(then)
    }
}

/// What some of the paper that moves could be, the likeliest first: worked out
/// when it comes to be tried.
type Guess<'g> = Box<dyn FnOnce() -> Vec<Fold> + 'g>;

/// Everything the paper that moves could be, the likeliest first; tucked in
/// between other layers too, as `tucked_in` has them, if that is given.
fn guesses<'g>(all: &'g Moving<'g>, tucked_in: Option<&'g Aim<'g>>) -> Vec<Guess<'g>> {
    let parts = all.parts(&all.moved(), |_| true);
    let folds = by_motions(all, &parts);
    let mut guesses: Vec<Guess<'g>> = Vec::new();
    // Where paper is tucked in is looked for among all the layers there are:
    // only once it is nothing simpler.
    let mut and_tucked = |folds: fn(&Moving<'_>) -> Vec<Fold>, moving: Moving<'g>| {
        let turned = tucked_in.filter(|_| moving.motions.len() == 2);
        let turned = turned.map(|aim| (aim, moving.clone()));
        guesses.push(Box::new(move || folds(&moving)));
        if let Some((aim, moving)) = turned {
            guesses.push(Box::new(move || tucked(&moving, aim)));
        }
    };
    let mut whole = |panels: &[usize]| and_tucked(one_fold, all.only(panels));
    // Each fold's paper whole; then, where that is several flaps that move in
    // more ways than one, each by itself.
    for fold in &folds {
        whole(&fold.concat());
    }
    for fold in folds.iter().filter(|fold| fold.len() > 1) {
        for flap in fold {
            if all.only(flap).motions.len() > 2 {
                whole(flap);
            }
        }
    }
    // Paper that one fold moves and another moves on: everything beyond each
    // line that changes, as the first of them takes it.
    for fold in &folds {
        let moving = all.only(&fold.concat());
        if folds.len() > 1 || moving.motions.len() > 2 {
            for part in beyond_each_line(&moving) {
                and_tucked(over_one_line, all.together(&part));
            }
        }
    }
    // One flap of several that make one motion.
    if parts.len() > folds.len() {
        for part in parts {
            and_tucked(over_one_line, all.together(&part));
        }
    }
    guesses
}

/// `parts` in the folds they could be: one that makes no motion another does
/// not make goes with it.
fn by_motions(all: &Moving<'_>, parts: &[Vec<usize>]) -> Vec<Vec<Vec<usize>>> {
    let mut folds: Vec<(BTreeSet<usize>, Vec<Vec<usize>>)> = Vec::new();
    for part in parts {
        let own: BTreeSet<usize> = part.iter().map(|&k| all.motion_of(k)).collect();
        let goes_with =
            |motions: &BTreeSet<usize>| own.is_subset(motions) || own.is_superset(motions);
        match folds.iter_mut().find(|(motions, _)| goes_with(motions)) {
            Some((motions, fold)) => {
                motions.extend(own);
                fold.push(part.clone());
            }
            None => folds.push((own, vec![part.clone()])),
        }
    }
    folds.into_iter().map(|(_, fold)| fold).collect()
}

/// Paper turned over one line, whatever moves within it besides.
fn over_one_line(moving: &Moving<'_>) -> Vec<Fold> {
    Mirror::read(moving, 1).map_or_else(Vec::new, |mirror| {
        [mirror.plain(), mirror.reversed()].concat()
    })
}

/// Paper turned over one line, in between the layers it lands among.
fn tucked(moving: &Moving<'_>, aim: &Aim<'_>) -> Vec<Fold> {
    Mirror::read(moving, 1).map_or_else(Vec::new, |mirror| mirror.tucked(aim))
}

/// For each line of the folded model along which a crease changes, the paper
/// beyond it that hangs on nothing else, the most panels first.
fn beyond_each_line(moving: &Moving<'_>) -> Vec<Vec<usize>> {
    let change = moving.change;
    let mut lines: Vec<(Line, Vec<usize>)> = Vec::new();
    for (number, seam) in change.seams.iter().enumerate() {
        if !seam.changes() || moving.sides(seam) == [STILL, STILL] {
            continue;
        }
        let Some(line) = moving.line(seam) else {
            continue;
        };
        match lines.iter_mut().find(|(known, _)| known.approx_eq(&line)) {
            Some((_, seams)) => seams.push(number),
            None => lines.push((line, vec![number])),
        }
    }
    let every: Vec<usize> = (0..change.panels.len()).collect();
    let mut found: Vec<Vec<usize>> = Vec::new();
    for (line, seams) in &lines {
        let cut: Vec<[usize; 2]> = seams.iter().map(|&s| change.seams[s].panels).collect();
        // The paper cut along the line where it changes.
        let parts = moving.parts(&every, |seam| !cut.contains(&seam.panels));
        for side in [Side::Positive, Side::Negative] {
            let is_beyond = |k: usize| {
                moving.motion_of(k) != STILL && Side::of_point(line, moving.middle(k)) == Some(side)
            };
            let mut beyond: Vec<usize> = parts
                .iter()
                .filter(|part| part.iter().all(|&k| is_beyond(k)))
                .filter(|part| cut.iter().flatten().any(|k| part.contains(k)))
                .flatten()
                .copied()
                .collect();
            beyond.sort_unstable();
            if !beyond.is_empty() && !found.contains(&beyond) {
                found.push(beyond);
            }
        }
    }
    found.sort_by_key(|part| std::cmp::Reverse(part.len()));
    found
}
