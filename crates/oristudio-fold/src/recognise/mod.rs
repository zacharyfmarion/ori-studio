//! Which folds take one crease pattern to the next: the steps of a diagram
//! whose folds nobody wrote down
//! (`implementation-plans/recognise-folds-between-patterns.md`).
//!
//! A step is given as its crease pattern, with what its picture shows of the
//! folded paper when it has one. [`recognise`] says what was done to the paper
//! since the state the step before left ([`Done`]): the engine's own folds,
//! each landed, or that it does not know. It never says a fold that does not
//! lead to the pattern.
//!
//! 1. **The goal** ([`goal`]): the pattern as it folds after that state, laid
//!    on its sheet by its creases ([`laid`]) and seen as its picture shows it,
//!    with the paper held that was ([`held`]).
//! 2. **The change** ([`change`]): how each piece of the sheet moved, and
//!    which creases were folded, opened or turned round. The patterns alone
//!    say it.
//! 3. **Guesses** ([`propose`]): the folds that move paper so.
//! 4. **The search** ([`search`]): each guess is folded with the engine and
//!    compared with the pattern.
//!
//! What a step is recognised as is a list of the engine's operations, made on
//! one another's states, so whatever can be done with a fold made in Fold can
//! be done with one found here: played, drawn with its arrows, put in words.
//! Nothing here knows of any of those.

mod aim;
mod change;
mod creases;
mod drawn;
mod fold;
mod goal;
mod held;
mod laid;
mod layers;
mod moving;
mod picture;
mod propose;
mod search;
mod symmetry;

pub use fold::{Fold, Found};
pub use picture::{Picture, SeenFace};

use std::cell::OnceCell;

use aim::Aim;
use change::{FlatPaper, Point};
use drawn::Drawn;
use goal::Goal;

use crate::complete::CompletionLimits;
use crate::import::{CreasePatternInput, ImportRefusal};
use crate::state::State;
use crate::witness::WitnessOrder;

/// What recognising one step may spend.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// Guesses folded, each time folds are looked for. That is more than once
    /// for a step that is not told at the first go: from one end and from the
    /// other, among all folds and plain ones, and with layers or the paper
    /// that holds still taken otherwise.
    pub tries: usize,
    /// Folds one step is taken to make at most.
    pub folds: usize,
    /// For each layer order looked for. Its deadline ends the whole.
    pub orders: CompletionLimits,
}

impl Default for Limits {
    fn default() -> Limits {
        Limits {
            tries: 30,
            folds: 7,
            orders: CompletionLimits {
                per_component: 64,
                max_nodes: Some(20_000),
                deadline: None,
            },
        }
    }
}

/// What a step does to the paper.
#[derive(Debug, Clone)]
pub enum Done {
    /// Nothing: it is folded as it was, with the creases it had.
    Nothing,
    /// It is folded as it was, with other creases: these, each folded and
    /// unfolded again. None of them when they are not known to be the
    /// precreases of one step.
    Creased(Vec<Found>),
    /// These folds, one after another. Where the two pictures contradict one
    /// another, the layers are first put as the later one has them.
    Folded(Vec<Found>),
    /// It undoes these folds: they lead from the step's own state back to the
    /// one before, so they are undone from the last to the first.
    Undone(Vec<Found>),
    /// The paper moved, and no folds were found that explain how.
    Unknown,
}

/// A step recognised.
#[derive(Debug, Clone)]
pub struct Step {
    /// The state it starts from, when that is not the one given: the same to
    /// look at, but turned as nobody could tell, or with layers that were
    /// hidden put as this step shows them to have been.
    pub start: Option<State>,
    pub done: Done,
    /// The step's own pattern folded, its layers as the folds found leave
    /// them: what the next step is read after.
    pub state: State,
    /// Where the pattern lies on the state's sheet: `x' = a x + b y + c`,
    /// `y' = d x + e y + f`, as `[a, b, c, d, e, f]`.
    pub laid: [f64; 6],
}

/// What takes `from` to the step drawn as `pattern`, of which `picture` is the
/// picture. A first step comes after nothing, and is only folded. Refused when
/// the pattern does not fold flat, or not to what the picture shows.
pub fn recognise(
    from: Option<&State>,
    pattern: &CreasePatternInput,
    picture: &Picture,
    limits: &Limits,
) -> Result<Step, ImportRefusal> {
    let laid = from.map(|from| laid::after(from, pattern)).transpose()?;
    let before = from.zip(laid.as_ref());
    let behind = picture.behind.iter();
    let behind = behind.filter_map(|&k| pattern.segments.get(k));
    let behind: Vec<_> = behind.map(|line| [line.from, line.to]).collect();
    let unmade = (!picture.to_make.is_empty())
        .then(|| creases::before_making(pattern, &picture.to_make, before));
    let pattern = unmade.as_ref().unwrap_or(pattern);
    let Some((from, laid)) = before else {
        let goal = Goal::first(pattern, picture)?;
        let step = goal
            .state(None, &limits.orders)
            .map(|state| goal.step(None, Done::Nothing, state));
        return step.ok_or_else(|| goal.refusal(&limits.orders));
    };
    let (goal, next) = Goal::after(from, pattern, laid, picture, &limits.orders)?;
    let is_known = |step: &Step| !matches!(step.done, Done::Unknown);
    let mut step = between(from, &goal, &behind, limits);
    if !step.as_ref().is_some_and(is_known)
        && let Some(goal) = next
    {
        let other = between(from, &goal, &behind, limits);
        step = other
            .filter(|other| is_known(other) || step.is_none())
            .or(step);
    }
    step.ok_or_else(|| goal.refusal(&limits.orders))
}

/// What takes `from` to `goal`, the creases `behind` of whose pattern were
/// folded behind. None when no order of its layers was found.
fn between(from: &State, goal: &Goal, behind: &[[Point; 2]], limits: &Limits) -> Option<Step> {
    let from = goal.start.as_ref().unwrap_or(from);
    let paper = FlatPaper::of_pattern(goal.pattern.unordered())?;
    // The goal with its layers as well as they can be told without the folds.
    let own = OnceCell::new();
    let own = || {
        own.get_or_init(|| goal.state(Some(from), &limits.orders))
            .as_ref()
    };
    let aim = Aim::new(paper, goal.seen.clone(), own);
    let search = |state: &State| search::folds(state, &aim, limits);
    let restacked = || {
        let must = [layers::showing(from), aim.denied_in(from)?].concat();
        let start = layers::restacked(from, own()?, &must, &limits.orders)?;
        let folds = search(&start)?;
        Some((Some(start), folds))
    };
    let told = |adjusting: bool| {
        let found = if adjusting {
            adjusted(from, &aim, own()?, limits).map(|folds| (None, folds))
        } else {
            search(from).map(|folds| (None, folds)).or_else(restacked)
        };
        if let Some((start, folds)) = &found
            && folds.is_empty()
        {
            let from = start.as_ref().unwrap_or(from);
            let state = goal.like(from, &limits.orders)?;
            let done = if creases::are_alike(from, &state) {
                Done::Nothing
            } else {
                let laid = goal.laid_in(&state);
                let behind = behind.iter().map(|ends| ends.map(|p| laid.apply(p)));
                let behind = Drawn::new(behind.collect());
                let precreases = creases::precreases(from, &state, &behind, &aim, limits);
                Done::Creased(precreases.unwrap_or_default())
            };
            return Some(goal.step(start.clone(), done, state));
        }
        // Undoing one fold can be told as several others, or undoing a reverse
        // fold as an unsink, neither of which is how anyone would tell it.
        let strain = found.as_ref().map(|(_, folds)| strain(folds));
        let limits = Limits {
            folds: match strain {
                Some((folds, sinks)) => folds - usize::from(sinks == 0),
                None => limits.folds,
            },
            ..*limits
        };
        if limits.folds > 0
            && let Some(own) = own()
        {
            let simpler =
                |undone: &Vec<Found>| strain.is_none_or(|strain| self::strain(undone) < strain);
            if let Some(undone) = undone(from, own, adjusting, &limits).filter(simpler) {
                let start = layers::relaid(from, &undone.last()?.state);
                return Some(goal.step(start, Done::Undone(undone), own.clone()));
            }
        }
        let (start, folds) = found?;
        let state = goal.like(&folds.last()?.state, &limits.orders)?;
        Some(goal.step(start, Done::Folded(folds), state))
    };
    let unknown = || Some(goal.step(None, Done::Unknown, own()?.clone()));
    told(false).or_else(|| told(true)).or_else(unknown)
}

/// The folds from `state` to `aim` when paper they leave where it is showed
/// other layers before, which no fold can explain: these are put in order
/// first, the rest as near as can be to how they lie in `next`. None when
/// there are no such layers, or no such folds.
fn adjusted(state: &State, aim: &Aim<'_>, next: &State, limits: &Limits) -> Option<Vec<Found>> {
    let must = aim.denied_in(state).filter(|must| !must.is_empty())?;
    let ordered = layers::restacked(state, next, &must, &limits.orders)?;
    let order = WitnessOrder::of_state(&ordered)?;
    let adjusted = Fold::AdjustOrder { order };
    let adjusted = adjusted.land(state, aim, &limits.orders).ok()?;
    let mut folds = search::folds(&adjusted.state, aim, limits)?;
    folds.insert(0, adjusted);
    Some(folds)
}

/// How far-fetched `folds` are as an account of a step: how many there are,
/// and how many of them sinks, since an unsink also brings out what a reverse
/// fold pushed in.
fn strain(folds: &[Found]) -> (usize, usize) {
    let sinks = folds
        .iter()
        .filter(|found| matches!(found.fold, Fold::Sink { .. } | Fold::Unsink { .. }));
    (folds.len(), sinks.count())
}

/// The folds that take `to` back to what shows of `from`, `adjusting` it
/// first or not; None when there are none to undo.
fn undone(from: &State, to: &State, adjusting: bool, limits: &Limits) -> Option<Vec<Found>> {
    let position = |id| from.face_position(id);
    let known = layers::showing(from)
        .into_iter()
        .filter_map(|[upper, lower]| Some([position(upper)?, position(lower)?]))
        .collect();
    let aim = Aim::new(FlatPaper::of_state(from), known, || Some(from));
    let folds = if adjusting {
        adjusted(to, &aim, from, limits)
    } else {
        search::folds(to, &aim, limits)
    };
    folds.filter(|folds| !folds.is_empty())
}
