//! Which way round a step's crease pattern is drawn.
//!
//! A square turned a quarter is the same square, so its outline fits a sheet
//! several ways. A pattern is taken as it is drawn, as nearly every one goes
//! on from the one before. But somebody can have gone on with a copy that was
//! turned, and nothing says so but the creases. Paper keeps those it has: a
//! pattern that has not got them as it is drawn, and has when it is turned, is
//! drawn turned.

use oristudio_geometry::Line;

use super::change::Point;
use super::drawn::{Drawn, SAME_PLACE, length};
use super::symmetry::sheet_turns;
use crate::import::{self, CreasePatternInput, ImportKind, ImportRefusal, Recovered};
use crate::isometry::Isometry;
use crate::state::State;

/// How many lines of the paper's creases have to be missing as it is drawn. A
/// few can be folds that were opened again and left out of the pattern, and
/// then made the other way.
const FEWEST: usize = 4;

/// How much of what is missing as it is drawn may be when it is turned.
const MOST_STILL_MISSING: f64 = 0.25;

/// How `pattern` lies on the sheet of `paper`, the state it follows.
pub(super) fn after(
    paper: &State,
    pattern: &CreasePatternInput,
) -> Result<Recovered, ImportRefusal> {
    let as_drawn = import::recover(pattern, Some(paper.sheet()))?;
    let creases = pattern.segments.iter();
    let creases = creases.filter(|s| !matches!(s.kind, ImportKind::Border | ImportKind::Aux));
    let drawn = creases.map(|s| [s.from, s.to].map(|p| as_drawn.to_sheet(p)));
    let drawn = Drawn::new(drawn.collect());
    let known = Drawn::of_state(paper);
    let missing = |turn: &Isometry| -> Vec<[Point; 2]> {
        let to_drawn = turn.inverse();
        let known = known.creases().iter();
        let known = known.map(|ends| ends.map(|p| to_drawn.apply(p)));
        known.flat_map(|ends| drawn.missing(ends)).collect()
    };
    let missing_as_drawn = missing(&Isometry::IDENTITY);
    if !are_on_lines(&missing_as_drawn, FEWEST) {
        return Ok(as_drawn);
    }
    let turns = sheet_turns(paper.sheet().outline()).into_iter();
    let least = turns
        .map(|turn| (total(&missing(&turn)), turn))
        .min_by(|a, b| a.0.total_cmp(&b.0));
    Ok(match least {
        Some((still, turn)) if still < MOST_STILL_MISSING * total(&missing_as_drawn) => {
            as_drawn.turned(turn)
        }
        _ => as_drawn,
    })
}

/// Whether these lie on so many lines at least.
fn are_on_lines(pieces: &[[Point; 2]], least: usize) -> bool {
    let mut lines: Vec<Line> = Vec::new();
    for ends in pieces {
        let is_on = |line: &Line| ends.iter().all(|&p| line.distance_to_point(p) < SAME_PLACE);
        if !lines.iter().any(is_on) {
            lines.extend(Line::from_points(ends[0], ends[1]));
        }
        if lines.len() == least {
            return true;
        }
    }
    false
}

fn total(pieces: &[[Point; 2]]) -> f64 {
    pieces.iter().map(|&ends| length(ends)).sum()
}
