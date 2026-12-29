//! What a step of a diagram did to the paper, as steps
//! (`implementation-plans/recognise-folds-between-patterns.md`).
//!
//! `oristudio_fold::recognise` tells the folds from one crease pattern to the
//! next. Each is written here as the step a document would store ([`written`])
//! and landed as any other step is, so a fold found is one more step to
//! whatever asks after it: how its paper moves ([`crate::motion`]), its
//! picture (`Bridge::step_action`), its words.

mod written;

use oristudio_fold::recognise::{Done, Found, Limits, Picture, SeenFace, recognise};
use oristudio_fold::{CreasePatternInput, ImportKind, ImportSegment, ImportSpace, Letter, View};
use serde::Serialize;
use wasm_bindgen::prelude::*;

use crate::bridge::{Bridge, Held};
use crate::io::IoRefusal;
use crate::wire::{Applied, BridgeError, BridgeRefusal, Outcome, Point, StoredStep};
use crate::{FoldEngine, bridge_error, to_js_value};
use written::Naming;

/// A step recognised, its states held.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Recognised {
    /// The step's own crease pattern folded: what the next is told from.
    pub state: u32,
    /// The state it starts from, when that is not the one given
    /// (`oristudio_fold::recognise::Step::start`).
    pub start: Option<u32>,
    pub done: What,
    /// The folds made, each on the one before. Those `undone` lead from
    /// `state` back to the start, and are undone from the last to the first.
    pub folds: Vec<FoldFound>,
    /// Where the pattern lies on the sheet: `x' = a x + b y + c`,
    /// `y' = d x + e y + f`, as `[a, b, c, d, e, f]`.
    pub laid: [f64; 6],
}

/// `oristudio_fold::recognise::Done`, without its folds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum What {
    Nothing,
    Creased,
    Folded,
    Undone,
    Unknown,
}

/// A fold found: the step that makes it, and what landing that answered, as of
/// any other step.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FoldFound {
    #[serde(flatten)]
    pub step: StoredStep,
    #[serde(flatten)]
    pub landed: Applied,
}

impl Bridge {
    /// What takes `from` to the step drawn as `pattern`, of which `picture`
    /// is the picture. A first step comes after nothing, and is only folded.
    pub fn recognise(
        &mut self,
        from: Option<u32>,
        pattern: &CreasePatternInput,
        picture: &Picture,
    ) -> Result<Outcome<Recognised>, BridgeError> {
        let before = match from.map(|from| self.flat_parent(from, "recognise")) {
            None => None,
            Some(before) => match before? {
                Ok(state) => Some(state),
                Err(refusal) => return Ok(Outcome::Refused(refusal)),
            },
        };
        let step = match recognise(before, pattern, picture, &Limits::default()) {
            Ok(step) => step,
            Err(refusal) => {
                let refusal = BridgeRefusal::Io(IoRefusal::Import(refusal));
                return Ok(Outcome::Refused(refusal.into()));
            }
        };
        let state = self.hold(Held::Given(step.state));
        let start = step.start.map(|start| self.hold(Held::Given(start)));
        let (done, parent, found) = match &step.done {
            Done::Nothing => (What::Nothing, None, &[][..]),
            Done::Unknown => (What::Unknown, None, &[][..]),
            Done::Creased(found) => (What::Creased, start.or(from), found.as_slice()),
            Done::Folded(found) => (What::Folded, start.or(from), found.as_slice()),
            Done::Undone(found) => (What::Undone, Some(state), found.as_slice()),
        };
        let folds = match parent {
            Some(parent) => self.land_all(parent, found)?,
            None => Some(Vec::new()),
        };
        let (done, folds) = match folds {
            Some(folds) => (done, folds),
            None => (What::Unknown, Vec::new()),
        };
        Ok(Outcome::Ok(Recognised {
            state,
            start,
            done,
            folds,
            laid: step.laid,
        }))
    }

    /// Folds found one on another, landed so from `parent`. None, with nothing
    /// held, when a step does not make what was found.
    fn land_all(
        &mut self,
        parent: u32,
        found: &[Found],
    ) -> Result<Option<Vec<FoldFound>>, BridgeError> {
        let mut folds: Vec<FoldFound> = Vec::with_capacity(found.len());
        for found in found {
            let parent = folds.last().map_or(parent, |fold| fold.landed.state);
            let Some(fold) = self.land(parent, found)? else {
                for fold in folds {
                    self.release(fold.landed.state);
                }
                return Ok(None);
            };
            folds.push(fold);
        }
        Ok(Some(folds))
    }

    fn land(&mut self, parent: u32, found: &Found) -> Result<Option<FoldFound>, BridgeError> {
        for naming in [Naming::ByCrease, Naming::ByPoints] {
            let Some(step) = written::step(self.flat_state(parent)?, found, naming) else {
                continue;
            };
            let Outcome::Ok(landed) = self.apply(parent, &step.op, &step.choices)? else {
                continue;
            };
            if found.leaves(self.flat_state(landed.state)?) {
                return Ok(Some(FoldFound { step, landed }));
            }
            self.release(landed.state);
        }
        Ok(None)
    }
}

// ---------------------------------------------------------------------------
// A step in rows of numbers, as the app sends it: a large pattern has
// thousands of lines, which serde would read one by one.

/// A crease that the step is still to make ([`Picture::to_make`]), or a fold.
const TO_MAKE: u8 = 4;
/// A crease that was folded behind ([`Picture::behind`]).
const BEHIND: u8 = 5;

/// A crease pattern, its coordinates y down as the kernel's are: four numbers
/// a line, its two ends, and what it is ([`kind_of`]).
fn pattern_of(lines: &[f64], kinds: &[u8]) -> Result<CreasePatternInput, BridgeError> {
    let (lines, rest) = lines.as_chunks::<4>();
    if !rest.is_empty() || lines.len() != kinds.len() {
        return Err(malformed("a line is four numbers and a kind"));
    }
    let segment = |(&[ax, ay, bx, by], &kind): (&[f64; 4], &u8)| {
        kind_of(kind).map(|kind| ImportSegment {
            from: [ax, ay],
            to: [bx, by],
            kind,
        })
    };
    let segments: Result<_, BridgeError> = lines.iter().zip(kinds).map(segment).collect();
    Ok(CreasePatternInput {
        space: ImportSpace::Model,
        segments: segments?,
    })
}

/// The paper's edge, a mountain, a valley, or a crease that is not folded,
/// there already or [`TO_MAKE`]. Which way that was, only [`BEHIND`] says.
fn kind_of(kind: u8) -> Result<ImportKind, BridgeError> {
    match kind {
        0 => Ok(ImportKind::Border),
        1 => Ok(ImportKind::Mountain),
        2 => Ok(ImportKind::Valley),
        3 | TO_MAKE | BEHIND => Ok(ImportKind::CreaseMark {
            letter: Letter::Valley,
        }),
        _ => Err(malformed("a line's kind is 0 to 5")),
    }
}

/// Its picture: five numbers a face ([`SeenFace`]), a point of it, how it is
/// turned, how deep it lies and whether its front shows; the outlines it
/// paints, two numbers a corner, each up to where in the corners it ends; two
/// faces by their numbers, wherever the one is shown to lie on the other;
/// what its pattern's lines are, some of them [`TO_MAKE`] or [`BEHIND`]; and
/// how it would show the state before ([`view_of`]).
fn picture_of(
    faces: &[f64],
    painted: &[f64],
    ends: &[u32],
    over: &[u32],
    kinds: &[u8],
    before: &[f64],
) -> Result<Picture, BridgeError> {
    let (faces, rest) = faces.as_chunks::<5>();
    let (corners, odd) = painted.as_chunks::<2>();
    let (over, single) = over.as_chunks::<2>();
    if !rest.is_empty() || !odd.is_empty() || !single.is_empty() {
        return Err(malformed(
            "a face is five numbers, and a corner two, as are two faces",
        ));
    }
    let over: Vec<[usize; 2]> = over
        .iter()
        .map(|pair| pair.map(|face| face as usize))
        .collect();
    if over.iter().flatten().any(|&face| face >= faces.len()) {
        return Err(malformed("a face lies on one that is not there"));
    }
    if faces
        .iter()
        .flatten()
        .chain(painted)
        .any(|x| !x.is_finite())
    {
        return Err(malformed("a picture's numbers must be finite"));
    }
    let starts = std::iter::once(&0).chain(ends);
    let outline = |(&start, &end): (&u32, &u32)| -> Option<Vec<Point>> {
        let corners = corners.get(start as usize..end as usize)?;
        Some(corners.to_vec())
    };
    let painted: Option<Vec<_>> = starts.zip(ends).map(outline).collect();
    let lines = |of: u8| (0..kinds.len()).filter(|&k| kinds[k] == of).collect();
    let seen = |&[x, y, turn, level, front]: &[f64; 5]| SeenFace {
        at: [x, y],
        turn,
        level: level as u32,
        front: front != 0.0,
    };
    Ok(Picture {
        faces: faces.iter().map(seen).collect(),
        painted: painted.ok_or_else(|| malformed("an outline ends past the corners there are"))?,
        over,
        to_make: lines(TO_MAKE),
        behind: lines(BEHIND),
        before: view_of(before)?,
    })
}

/// A view in two numbers: whether it is of the back, and how far it is
/// turned. None at all for no view.
fn view_of(numbers: &[f64]) -> Result<Option<View>, BridgeError> {
    match *numbers {
        [] => Ok(None),
        [flipped, rotation] if rotation.is_finite() => Ok(Some(View {
            flipped: flipped != 0.0,
            rotation,
        })),
        _ => Err(malformed("a view is a side and a finite turn")),
    }
}

fn malformed(message: &str) -> BridgeError {
    BridgeError::InvalidInput(message.to_string())
}

#[wasm_bindgen]
impl FoldEngine {
    /// What takes the paper from `from` to the step drawn as these lines, of
    /// which this is the picture: `Outcome<FoldRecognised>` in TS. See
    /// [`pattern_of`] and [`picture_of`] for the numbers.
    #[allow(clippy::too_many_arguments)] // Rows of numbers cross to wasm only as arguments.
    pub fn recognise(
        &mut self,
        from: Option<u32>,
        lines: &[f64],
        kinds: &[u8],
        faces: &[f64],
        painted: &[f64],
        painted_ends: &[u32],
        over: &[u32],
        before: &[f64],
    ) -> Result<JsValue, JsValue> {
        let recognised = pattern_of(lines, kinds).and_then(|pattern| {
            let picture = picture_of(faces, painted, painted_ends, over, kinds, before)?;
            self.inner.recognise(from, &pattern, &picture)
        });
        to_js_value(&recognised.map_err(bridge_error)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_step_is_read_from_rows_of_numbers() {
        let lines: Vec<f64> = (0..12).map(f64::from).collect();
        let lines = [lines, vec![0.5; 4]].concat();
        let pattern = pattern_of(&lines, &[0, 2, TO_MAKE, BEHIND]);
        let segments = pattern.map(|pattern| pattern.segments).unwrap_or_default();
        let crease = ImportKind::CreaseMark {
            letter: Letter::Valley,
        };
        let read: Vec<_> = segments.iter().map(|s| (s.from, s.to, s.kind)).collect();
        assert_eq!(
            read,
            [
                ([0.0, 1.0], [2.0, 3.0], ImportKind::Border),
                ([4.0, 5.0], [6.0, 7.0], ImportKind::Valley),
                ([8.0, 9.0], [10.0, 11.0], crease),
                ([0.5, 0.5], [0.5, 0.5], crease),
            ]
        );
        assert!(pattern_of(&[0.0; 5], &[1]).is_err());
        assert!(pattern_of(&[0.0; 8], &[1]).is_err());
        assert!(pattern_of(&[0.0; 4], &[6]).is_err());

        let corners: Vec<f64> = (0..14).map(f64::from).collect();
        let faces = [[0.5, 0.25, 3.0, 2.0, 1.0], [0.0; 5]].concat();
        let kinds = [0, TO_MAKE, 3, TO_MAKE, BEHIND];
        let picture = picture_of(&faces, &corners, &[3, 7], &[1, 0], &kinds, &[1.0, 0.5]);
        let picture = picture.unwrap_or_default();
        assert_eq!((picture.to_make, picture.behind), (vec![1, 3], vec![4]));
        let turned_over = View {
            flipped: true,
            rotation: 0.5,
        };
        assert_eq!(picture.before, Some(turned_over));
        assert_eq!(
            picture.faces[0],
            SeenFace {
                at: [0.5, 0.25],
                turn: 3.0,
                level: 2,
                front: true
            }
        );
        assert_eq!(picture.over, [[1, 0]]);
        let sizes: Vec<usize> = picture.painted.iter().map(Vec::len).collect();
        assert_eq!(sizes, [3, 4]);
        assert_eq!(picture.painted[1][0], [6.0, 7.0]);
        let none = picture_of(&[], &[], &[], &[], &[], &[]);
        assert_eq!(none.unwrap_or_default(), Picture::default());
        assert!(picture_of(&[], &corners, &[3, 8], &[], &[], &[]).is_err());
        assert!(picture_of(&[], &corners, &[4, 3], &[], &[], &[]).is_err());
        assert!(picture_of(&faces, &[], &[], &[1], &[], &[]).is_err());
        assert!(picture_of(&faces, &[], &[], &[0, 2], &[], &[]).is_err());
        assert!(picture_of(&[f64::NAN; 5], &[], &[], &[], &[], &[]).is_err());
        assert!(picture_of(&[], &[], &[], &[], &[], &[1.0]).is_err());
        assert!(picture_of(&[], &[], &[], &[], &[], &[0.0, f64::NAN]).is_err());
    }
}
