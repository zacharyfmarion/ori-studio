//! Turn over, Rotate and the 3D turn on a 3D state
//! (`implementation-plans/fold-3d-folds.md`, "UX", "Turn over and Rotate";
//! `implementation-plans/fold-3d-hold-still.md` §4): they stay stored view
//! steps, and on a 3D state they turn its home camera, as a model is turned
//! over in the hands.
//!
//! The view is the camera a 3D state is shown from at rest, the same [`View`]
//! a flat state keeps outside its model frame: turned over (seen from −z) and
//! rotated about z. Nothing the gate derives reads it (Edit's admission, the
//! placement, the planes and their checks are all in the model frame), so a
//! view step keeps every derived fact and only the view and the step change,
//! as `State::turn_over_about` and `State::rotate` do for a flat state. The
//! orbit a pane adds is relative to this camera and never stored.
//!
//! # The 3D turn
//!
//! A `rotate-3d` step turns the model freely ([`Turn3d`]): G, a rotation in
//! the display axes of the state it turns, the table's (x right, y away
//! across the table, z up off it, where the pane's top view looks down), so it
//! means the same whatever orbit the pane shows, and replays without a
//! camera. It is stored as the home camera's tilt, a rotation of the model
//! frame that the view's turn E follows: the home camera is H = E·tilt
//! ([`SpatialParts::home`]), and the step sets tilt' = E⁻¹·G·E·tilt, so
//! H' = G·H. It too is a view step: no pose moves, so the root stays on the
//! table, every plane, cell, contact and order is the parent's, and no later
//! landing asks for `up` because of a turn. Turn over and Rotate still change
//! only E, composing in the display frame, so after a tilt they turn the
//! model as it is seen: H' = F·H.
//!
//! A flat state has no tilt: it is seen face-on. So the 3D turn refuses a
//! flat parent ([`SpatialRefusal::FlatParent`]), and a tilted state that
//! lands flat, or has a pattern imported after it, is first laid back to the
//! nearest face-on view ([`SpatialParts::face_on_view`]).

use std::sync::Arc;

use crate::numerics::TOL;
use crate::turn::TurnAxis;
use crate::view::{HomeView, View};

use super::pose::{Pose, cross, dot, norm, unit};
use super::refusal::SpatialRefusal;
use super::{SpatialParts, SpatialState};

/// How close to the identity a turned tilt is stored as none: a model turned
/// back to where it was has no tilt, as one never turned has none.
const IDENTITY_TILT: f64 = 1e-12;

/// A free turn of a 3D model (plan L1): front/back, then left/right, then
/// spin, about the fixed display axes of the state it turns, the table's
/// (`implementation-plans/fold-3d-hold-still.md` §15), in degrees, each in
/// (−180, 180].
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Turn3d {
    front_back: f64,
    left_right: f64,
    spin: f64,
}

impl Turn3d {
    /// The turn by these degrees; none unless each is a finite number in
    /// (−180, 180].
    ///
    /// - `front_back` is about the table's left-to-right line, x: positive
    ///   tips the top, +z, toward the front, −y, where the viewer stands.
    /// - `left_right` is about the table's front-to-back line, y: positive
    ///   tips the top to the right, +x.
    /// - `spin` is about the table's normal, z: positive turns the model
    ///   counter-clockwise seen from above, as Rotate does.
    pub fn new(front_back: f64, left_right: f64, spin: f64) -> Option<Turn3d> {
        let degrees = |d: f64| d.is_finite() && d > -180.0 && d <= 180.0;
        (degrees(front_back) && degrees(left_right) && degrees(spin)).then_some(Turn3d {
            front_back,
            left_right,
            spin,
        })
    }

    pub fn front_back(&self) -> f64 {
        self.front_back
    }

    pub fn left_right(&self) -> f64 {
        self.left_right
    }

    pub fn spin(&self) -> f64 {
        self.spin
    }

    /// G = Rz(spin)·Ry(left_right)·Rx(front_back), in the table's axes: a
    /// rotation with no translation, exact at every multiple of 90°, so a
    /// quarter or a half turn on one axis is one exactly. Stages 1–4 stood
    /// the held face up and composed Ry(spin)·Rz(−left_right)·Rx(front_back);
    /// this is that conjugated by M = Rx(90°), the same angles about the
    /// table's axes.
    pub fn rotation(&self) -> Pose {
        let about = |axis: [f64; 3], degrees: f64| {
            let (cos, sin) = cos_sin_degrees(degrees);
            Pose::about_line([0.0; 3], axis, cos, sin)
        };
        let front_back = about([1.0, 0.0, 0.0], self.front_back);
        let left_right = about([0.0, 1.0, 0.0], self.left_right);
        let spin = about([0.0, 0.0, 1.0], self.spin);
        spin.compose(&left_right.compose(&front_back))
    }
}

/// The cosine and sine of an angle in degrees, exact at every multiple of
/// 90° (`angle::cos_sin` is the same for Edit's 1e-7° units).
fn cos_sin_degrees(degrees: f64) -> (f64, f64) {
    let quarters = degrees / 90.0;
    if quarters.fract() == 0.0 {
        return match (quarters as i64).rem_euclid(4) {
            0 => (1.0, 0.0),
            1 => (0.0, 1.0),
            2 => (-1.0, 0.0),
            _ => (0.0, -1.0),
        };
    }
    let (sin, cos) = degrees.to_radians().sin_cos();
    (cos, sin)
}

/// Whether a rotation is within [`IDENTITY_TILT`] of the identity, entry by
/// entry.
fn is_identity(rotation: &Pose) -> bool {
    rotation.r.iter().enumerate().all(|(i, row)| {
        row.iter().enumerate().all(|(j, &x)| {
            let identity = if i == j { 1.0 } else { 0.0 };
            (x - identity).abs() <= IDENTITY_TILT
        })
    })
}

impl SpatialParts {
    /// The home camera, model frame to display: the view's turn E
    /// ([`Pose::embed`] of its transform, a turned-over view being a half
    /// turn about the display's vertical) after the tilt, H = E·tilt. With
    /// no tilt it is E, bit for bit.
    pub fn home(&self) -> Pose {
        let turn = Pose::embed(&self.view.transform());
        match &self.tilt {
            Some(tilt) => turn.compose(tilt),
            None => turn,
        }
    }

    /// The view and the tilt as the wire sends them ([`HomeView`]).
    pub fn home_view(&self) -> HomeView {
        HomeView {
            tilt: self.tilt.map(|tilt| tilt.r),
            ..self.view.into()
        }
    }

    /// The face-on view nearest the home camera: the view a tilted model
    /// lands flat with, or has a pattern imported after it with (plan L13).
    ///
    /// The table's normal is seen along n = H·ẑ. It is brought to +ẑ, toward
    /// the viewer, when n leans that way by more than [`TOL`], to −ẑ when it
    /// leans away by more than that, and to the side the view shows (its
    /// `flipped`) when it is edge-on. The least rotation Q that does so leaves
    /// a camera Q·H that is face-on, and the view is read from it: its turn
    /// about z, seen from +z or, turned over, from −z. With no tilt this is
    /// the view itself, bit for bit: nothing is read back.
    pub fn face_on_view(&self) -> View {
        if self.tilt.is_none() {
            return self.view;
        }
        let home = self.home();
        let normal = home.normal();
        let toward = if normal[2] > TOL {
            true
        } else if normal[2] < -TOL {
            false
        } else {
            !self.view.flipped
        };
        let target = [0.0, 0.0, if toward { 1.0 } else { -1.0 }];
        let axis = cross(normal, target);
        // The target is on the normal's side, so the two are never opposite:
        // no axis means the normal is the target already.
        let face_on = match unit(axis) {
            Some(unit_axis) => {
                Pose::about_line([0.0; 3], unit_axis, dot(normal, target), norm(axis))
                    .compose(&home)
            }
            None => home,
        };
        let r = face_on.r;
        let angle = if toward {
            r[1][0].atan2(r[0][0])
        } else {
            (-r[1][0]).atan2(-r[0][0])
        };
        View {
            flipped: !toward,
            rotation: 0.0,
        }
        .rotated(angle)
    }

    /// Lay the parts back to their face-on view
    /// ([`SpatialParts::face_on_view`]), with no tilt: what every landing
    /// flat and every import after them does first. Parts with no tilt are
    /// left as they are.
    pub(crate) fn lay_back(&mut self) {
        if self.tilt.is_some() {
            self.view = self.face_on_view();
            self.tilt = None;
        }
    }
}

impl SpatialState {
    /// The same model seen from `view`, as step `step`: the paper, its planes
    /// and its order are this state's, unchanged.
    pub fn with_view(&self, view: View, step: u32) -> SpatialState {
        let mut parts = self.parts.clone();
        parts.view = view;
        parts.step = step;
        SpatialState {
            parts,
            derived: Arc::clone(&self.derived),
        }
    }

    /// Turn the model over about the display axis `axis`, as one step: its
    /// home camera moves to the other side, as a flat state's view does
    /// (`State::turn_over_about`).
    pub fn turn_over_about(&self, axis: TurnAxis) -> SpatialState {
        let view = self.parts.view.turned_over();
        let view = match axis {
            TurnAxis::Vertical => view,
            TurnAxis::Horizontal => view.rotated(std::f64::consts::PI),
        };
        self.with_view(view, self.parts.step + 1)
    }

    /// Rotate the home camera by `angle` radians, counter-clockwise on the
    /// display, as one step (`State::rotate`).
    pub fn rotate(&self, angle: f64) -> SpatialState {
        self.with_view(self.parts.view.rotated(angle), self.parts.step + 1)
    }

    /// Turn the model by `turn`, as one step (see the module docs): the tilt
    /// becomes E⁻¹·G·E·tilt, so the home camera becomes G·H, and every
    /// derived fact is this state's, shared. A tilt within 1e-12 of the
    /// identity is stored as none. A state with no open crease is refused
    /// ([`SpatialRefusal::FlatParent`]): flat paper keeps no tilt.
    pub fn turned_3d(&self, turn: Turn3d) -> Result<SpatialState, SpatialRefusal> {
        if self.is_flat() {
            return Err(SpatialRefusal::FlatParent);
        }
        let camera = Pose::embed(&self.parts.view.transform());
        let turned = camera.inverse().compose(&turn.rotation()).compose(&camera);
        let turned = match &self.parts.tilt {
            Some(tilt) => turned.compose(tilt),
            None => turned,
        };
        let mut parts = self.parts.clone();
        // A rotation of the model frame: no translation, not even a −0.
        parts.tilt = (!is_identity(&turned)).then_some(Pose {
            r: turned.r,
            t: [0.0; 3],
        });
        parts.step += 1;
        Ok(SpatialState {
            parts,
            derived: Arc::clone(&self.derived),
        })
    }
}

#[cfg(test)]
mod tests {
    use std::fmt;

    use oristudio_geometry::Line;

    use super::*;
    use crate::fold::PlainFold;
    use crate::pattern::{CreaseKind, Letter};
    use crate::refusal::Side;
    use crate::sheet::Sheet;
    use crate::spatial::{FoldAngle, Normalised, SideOrder};
    use crate::state::State;
    use crate::view::{Direction, StartSide};

    /// The square with its right half standing at 90°, a valley.
    fn standing() -> SpatialState {
        let square =
            State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
        let x = Line::new([1.0, 0.0], 0.5).unwrap_or_else(|| unreachable!());
        let creased = square
            .precrease(&PlainFold::new(x, Side::Positive, Direction::Valley))
            .unwrap_or_else(|e| panic!("{e}"))
            .state;
        let mut parts = SpatialParts::from_state(&creased);
        let k = parts
            .creases
            .iter()
            .position(|c| matches!(c.kind, CreaseKind::Flat(_)))
            .unwrap_or_else(|| unreachable!());
        parts.creases[k].kind = CreaseKind::Folded(Letter::Valley);
        let right = FoldAngle::from_degrees(90.0).unwrap_or_else(|| unreachable!());
        parts.open.insert(parts.creases[k].id, right);
        parts.root = parts.face_at([0.25, 0.5]).unwrap_or_else(|| unreachable!());
        parts.root_pose = Pose::IDENTITY;
        parts.order = SideOrder::new();
        SpatialState::make(parts).unwrap_or_else(|e| panic!("{e}"))
    }

    fn turn(front_back: f64, left_right: f64, spin: f64) -> Turn3d {
        Turn3d::new(front_back, left_right, spin)
            .unwrap_or_else(|| panic!("{front_back}, {left_right}, {spin}"))
    }

    /// The rotation by `angle` radians about the unit `axis`.
    fn about(axis: [f64; 3], angle: f64) -> Pose {
        Pose::about_line([0.0; 3], axis, angle.cos(), angle.sin())
    }

    /// The largest difference between two rotations, entry by entry.
    fn apart(a: &Pose, b: &Pose) -> f64 {
        a.r.iter()
            .flatten()
            .zip(b.r.iter().flatten())
            .map(|(x, y)| (x - y).abs())
            .fold(0.0, f64::max)
    }

    /// A view step changes the view and the step and nothing else: the
    /// parts but those two, and every derived fact, are the state's own.
    #[test]
    fn a_view_step_turns_the_home_camera_and_keeps_the_paper() {
        let state = standing();
        let turned = state.turn_over_about(TurnAxis::Vertical);
        assert_eq!(turned.parts().view, state.parts().view.turned_over());
        assert_eq!(turned.parts().step, state.parts().step + 1);
        assert!(Arc::ptr_eq(&turned.derived, &state.derived));
        let unviewed = |s: &SpatialState| SpatialParts {
            view: View::default(),
            step: 0,
            ..s.parts().clone()
        };
        assert_eq!(unviewed(&turned), unviewed(&state));

        let top_to_bottom = state.turn_over_about(TurnAxis::Horizontal);
        assert_eq!(
            top_to_bottom.parts().view,
            state
                .parts()
                .view
                .turned_over()
                .rotated(std::f64::consts::PI)
        );
        let rotated = state.rotate(0.25);
        assert_eq!(rotated.parts().view, state.parts().view.rotated(0.25));
        assert_eq!(rotated.parts().step, state.parts().step + 1);

        // Turned over twice, the camera is home again.
        let back = turned.turn_over_about(TurnAxis::Vertical);
        assert_eq!(back.parts().view, state.parts().view);
        // The scene shows the state from its camera.
        let scene = turned.scene().unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(scene.view, turned.parts().view.into());
        assert!(scene.flipped);
    }

    /// The pure turns of the plan's table: G is exactly the half turn or the
    /// quarter turn it names, and the axes go the way section 15 says, about
    /// the table's.
    #[test]
    fn a_turns_rotation_is_g_in_the_tables_axes() {
        // Left/right 180 is a half turn about y, front/back 180 one about x,
        // and spin 180 one about the table's normal, z.
        assert_eq!(
            turn(0.0, 180.0, 0.0).rotation().r,
            [[-1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, -1.0]]
        );
        assert_eq!(
            turn(180.0, 0.0, 0.0).rotation().r,
            [[1.0, 0.0, 0.0], [0.0, -1.0, 0.0], [0.0, 0.0, -1.0]]
        );
        assert_eq!(
            turn(0.0, 0.0, 180.0).rotation().r,
            [[-1.0, 0.0, 0.0], [0.0, -1.0, 0.0], [0.0, 0.0, 1.0]]
        );
        // Front/back tips the top toward the front, where the viewer stands;
        // left/right tips it to the right; spin turns +x toward +y,
        // counter-clockwise seen from above.
        let top = [0.0, 0.0, 1.0];
        let tipped = turn(90.0, 0.0, 0.0).rotation().rotate(top);
        assert_eq!(tipped, [0.0, -1.0, 0.0]);
        let leaned = turn(0.0, 90.0, 0.0).rotation().rotate(top);
        assert_eq!(leaned, [1.0, 0.0, 0.0]);
        let spun = turn(0.0, 0.0, 90.0).rotation().rotate([1.0, 0.0, 0.0]);
        assert_eq!(spun, [0.0, 1.0, 0.0]);
        // Spin is Rotate's turn: a model spun by an angle is the one Rotate
        // turns counter-clockwise by it.
        let rotate = about([0.0, 0.0, 1.0], 33.0f64.to_radians());
        assert!(apart(&turn(0.0, 0.0, 33.0).rotation(), &rotate) < 1e-15);
        // The order: front/back first, then left/right, then spin.
        let (a, b, c) = (20.0f64, -35.0f64, 50.0f64);
        let expected = about([0.0, 0.0, 1.0], c.to_radians())
            .compose(&about([0.0, 1.0, 0.0], b.to_radians()))
            .compose(&about([1.0, 0.0, 0.0], a.to_radians()));
        assert!(apart(&turn(a, b, c).rotation(), &expected) < 1e-15);
        assert_eq!(turn(a, b, c).rotation().t, [0.0; 3]);
        // Each angle in (−180, 180], finite.
        assert!(Turn3d::new(180.0, -179.999, 0.0).is_some());
        for bad in [-180.0, 180.000_001, f64::NAN, f64::INFINITY] {
            assert_eq!(Turn3d::new(bad, 0.0, 0.0), None, "{bad}");
            assert_eq!(Turn3d::new(0.0, bad, 0.0), None, "{bad}");
            assert_eq!(Turn3d::new(0.0, 0.0, bad), None, "{bad}");
        }
    }

    /// Section 15: G is stage 1–4's composition, Ry(spin)·Rz(−left_right)·
    /// Rx(front_back) with the held face standing, conjugated by M = Rx(90°),
    /// which lays that face on the table: the same angles about the table's
    /// axes, to rounding, quarter and half turns among them.
    #[test]
    fn g_is_the_standing_turn_conjugated_onto_the_table() {
        let m = Pose {
            r: [[1.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0, 1.0, 0.0]],
            t: [0.0; 3],
        };
        let standing = |t: &Turn3d| {
            about([0.0, 1.0, 0.0], t.spin().to_radians())
                .compose(&about([0.0, 0.0, 1.0], -t.left_right().to_radians()))
                .compose(&about([1.0, 0.0, 0.0], t.front_back().to_radians()))
        };
        let angles = [
            -179.5, -135.0, -90.0, -61.25, -12.5, 0.0, 7.75, 45.0, 90.0, 123.4, 180.0,
        ];
        for &a in &angles {
            for &b in &angles {
                for &c in &angles {
                    let t = turn(a, b, c);
                    let conjugate = m.compose(&standing(&t)).compose(&m.inverse());
                    assert!(apart(&t.rotation(), &conjugate) < 1e-15, "{t:?}");
                }
            }
        }
    }

    /// H' = G·H, from any view, every derived fact shared; and two turns
    /// compose, H'' = G₂·G₁·H.
    #[test]
    fn a_3d_turn_turns_the_home_camera_by_g_and_keeps_the_paper() {
        for state in [
            standing(),
            standing().rotate(0.4),
            standing().turn_over_about(TurnAxis::Vertical).rotate(-1.1),
        ] {
            // Stage 1–4's (20, −35, 50) and (−170, 12.5, 180), re-expressed
            // in the table's angles (section 15): the same rotations.
            let first = turn(54.355_019, 38.866_423, 47.448_197);
            let turned = state.turned_3d(first).unwrap_or_else(|e| panic!("{e}"));
            let expected = first.rotation().compose(&state.parts().home());
            assert!(apart(&turned.parts().home(), &expected) < 1e-15);
            assert!(Arc::ptr_eq(&turned.derived, &state.derived));
            assert_eq!(turned.parts().step, state.parts().step + 1);
            assert_eq!(turned.parts().view, state.parts().view);
            let tilt = turned.parts().tilt.unwrap_or_else(|| panic!("no tilt"));
            assert_eq!(tilt.t, [0.0; 3]);
            assert!(tilt.rigidity_error() < 1e-15);
            let untilted = |s: &SpatialState| SpatialParts {
                tilt: None,
                step: 0,
                ..s.parts().clone()
            };
            assert_eq!(untilted(&turned), untilted(&state));
            // No pose moves: the root's is the parent's, on the table.
            assert_eq!(turned.poses(), state.poses());
            assert_eq!(turned.table(), state.table());

            let second = turn(10.0, 0.0, -167.5);
            let again = turned.turned_3d(second).unwrap_or_else(|e| panic!("{e}"));
            let expected = second
                .rotation()
                .compose(&first.rotation())
                .compose(&state.parts().home());
            assert!(apart(&again.parts().home(), &expected) < 1e-14);
            assert_eq!(again.parts().step, state.parts().step + 2);
        }
    }

    /// Turn over and Rotate after a tilt turn the model as it is seen:
    /// H' = F·H, F the half turn about the table's front-to-back line (side
    /// to side) or its left-to-right line (top to bottom), or the turn about
    /// its normal.
    #[test]
    fn turn_over_and_rotate_after_a_tilt_turn_the_model_as_seen() {
        // Stage 1–4's (25, 10, −40), re-expressed in the table's angles.
        let tilted = standing()
            .rotate(0.3)
            .turned_3d(turn(33.290_12, -39.273_45, -12.962_479))
            .unwrap_or_else(|e| panic!("{e}"));
        let home = tilted.parts().home();
        let cases = [
            (
                tilted.turn_over_about(TurnAxis::Vertical),
                turn(0.0, 180.0, 0.0).rotation(),
            ),
            (
                tilted.turn_over_about(TurnAxis::Horizontal),
                turn(180.0, 0.0, 0.0).rotation(),
            ),
            (tilted.rotate(0.7), about([0.0, 0.0, 1.0], 0.7)),
        ];
        for (seen, f) in cases {
            assert_eq!(seen.parts().tilt, tilted.parts().tilt);
            assert!(apart(&seen.parts().home(), &f.compose(&home)) < 1e-15);
        }
    }

    /// A turn that ends where it began stores no tilt, and an all-zero turn
    /// is a step with none.
    #[test]
    fn an_identity_tilt_is_stored_as_none() {
        let state = standing().rotate(0.9);
        let still = state
            .turned_3d(turn(0.0, 0.0, 0.0))
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(still.parts().tilt, None);
        assert_eq!(still.parts().step, state.parts().step + 1);
        let there = state
            .turned_3d(turn(0.0, 30.0, 0.0))
            .unwrap_or_else(|e| panic!("{e}"));
        assert!(there.parts().tilt.is_some());
        let back = there
            .turned_3d(turn(0.0, -30.0, 0.0))
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(back.parts().tilt, None);
        assert_eq!(back.parts().home(), state.parts().home());
        // A whole turn about one axis in two halves comes back too.
        let half = turn(180.0, 0.0, 0.0);
        let round = state
            .turned_3d(half)
            .and_then(|s| s.turned_3d(half))
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(round.parts().tilt, None);
    }

    /// Flat paper keeps no tilt: its 3D turn is refused, with a typed code.
    #[test]
    fn a_flat_parent_is_refused() {
        let square =
            State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
        let flat =
            SpatialState::make(SpatialParts::from_state(&square)).unwrap_or_else(|e| panic!("{e}"));
        assert!(flat.is_flat());
        let refused = flat.turned_3d(turn(10.0, 0.0, 0.0));
        assert_eq!(refused.as_ref().err(), Some(&SpatialRefusal::FlatParent));
        assert_eq!(refused.err().map(|e| e.code()), Some("flat_parent"));
    }

    /// The Debug form before the tilt existed, field for field.
    struct Untilted<'a>(&'a SpatialParts);

    impl fmt::Debug for Untilted<'_> {
        fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
            let p = self.0;
            let mut s = f.debug_struct("SpatialParts");
            s.field("sheet", &p.sheet)
                .field("vertices", &p.vertices)
                .field("creases", &p.creases)
                .field("faces", &p.faces)
                .field("open", &p.open)
                .field("order", &p.order)
                .field("root", &p.root)
                .field("root_pose", &p.root_pose)
                .field("view", &p.view)
                .field("step", &p.step);
            if !p.marks.is_empty() {
                s.field("marks", &p.marks);
            }
            s.finish()
        }
    }

    /// With no tilt, parts print exactly what they printed before the field
    /// was there; with one, they print it.
    #[test]
    fn no_tilt_prints_nothing() {
        let state = standing().rotate(0.2);
        let parts = state.parts();
        assert_eq!(format!("{parts:?}"), format!("{:?}", Untilted(parts)));
        assert_eq!(format!("{parts:#?}"), format!("{:#?}", Untilted(parts)));
        let tilted = state
            .turned_3d(turn(5.0, 0.0, 0.0))
            .unwrap_or_else(|e| panic!("{e}"));
        let printed = format!("{:?}", tilted.parts());
        assert!(printed.contains("tilt: Pose"), "{printed}");
        // The wire sends a tilt only when there is one.
        assert_eq!(parts.home_view(), HomeView::from(parts.view));
        assert_eq!(
            tilted.parts().home_view().tilt,
            tilted.parts().tilt.map(|t| t.r)
        );
        let scene = tilted.scene().unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(scene.view, tilted.parts().home_view());
    }

    /// Parts with this view and tilt.
    fn tilted(view: View, tilt: Pose) -> SpatialParts {
        SpatialParts {
            view,
            tilt: Some(tilt),
            ..standing().parts().clone()
        }
    }

    fn assert_view(actual: View, expected: View, case: &str) {
        assert_eq!(actual.flipped, expected.flipped, "{case}");
        let gap = (actual.rotation - expected.rotation).abs();
        let gap = gap.min(std::f64::consts::TAU - gap);
        assert!(gap < 1e-12, "{case}: {actual:?} against {expected:?}");
    }

    /// The lay-back: a model tipped about a line on the table lies back to
    /// its view, spun about the table's normal it keeps the spin, and tipped
    /// past edge-on it lies on its other side; edge-on it keeps the side the
    /// view shows; with no tilt nothing is read.
    #[test]
    fn a_tilt_lays_back_to_the_nearest_face_on_view() {
        let up = View::default().rotated(0.3);
        let down = up.turned_over();
        let x = [1.0, 0.0, 0.0];
        let z = [0.0, 0.0, 1.0];
        let tip = |degrees: f64| about(x, f64::to_radians(degrees));
        let spun = about(z, 0.5);

        // Near +z: tipped by 20° about a table line, and spun as well.
        let near_up = tilted(up, spun.compose(&tip(20.0))).face_on_view();
        assert_view(near_up, View::default().rotated(0.8), "near +z");
        assert_view(tilted(up, tip(-70.0)).face_on_view(), up, "tipped back");
        // Turned over, tipped the same: the view keeps its side.
        assert_view(tilted(down, tip(20.0)).face_on_view(), down, "turned over");

        // Near −z: tipped by 160°, past edge-on, it lies on its other side,
        // the half turn about the tipping line after the spin.
        let near_down = tilted(up, spun.compose(&tip(160.0))).face_on_view();
        let expected = View {
            flipped: true,
            rotation: 0.0,
        }
        .rotated(0.8 - std::f64::consts::PI);
        assert_view(near_down, expected, "near −z");

        // Edge-on: exactly a quarter turn, the table's normal in the screen.
        // It keeps the side its view shows, and so its view.
        let quarter = turn(90.0, 0.0, 0.0).rotation();
        assert_eq!(tilted(up, quarter).home().normal()[2], 0.0);
        assert_view(tilted(up, quarter).face_on_view(), up, "edge-on");
        assert_eq!(tilted(down, quarter).home().normal()[2], 0.0);
        assert_view(
            tilted(down, quarter).face_on_view(),
            down,
            "edge-on, turned over",
        );

        // With no tilt, the view itself, bit for bit, and nothing changes.
        let parts = SpatialParts {
            tilt: None,
            ..tilted(View::default().rotated(1.234_567), tip(10.0))
        };
        assert_eq!(
            parts.face_on_view().rotation.to_bits(),
            parts.view.rotation.to_bits()
        );
        let mut laid = parts.clone();
        laid.lay_back();
        assert_eq!(laid, parts);
        assert_eq!(format!("{laid:?}"), format!("{parts:?}"));
        // With one, the view is the face-on one and the tilt is gone.
        let mut laid = tilted(up, spun.compose(&tip(20.0)));
        laid.lay_back();
        assert_eq!(laid.tilt, None);
        assert_view(laid.view, View::default().rotated(0.8), "laid");
    }

    /// The return to flat lays a tilted model back first; an untilted one
    /// lands as it always has.
    #[test]
    fn a_tilted_model_lands_flat_face_on() {
        let state = standing().rotate(0.3);
        let unfolded = |parts: &SpatialParts| {
            let mut parts = parts.clone();
            let (edge, _) = parts
                .open
                .pop_first()
                .unwrap_or_else(|| panic!("no open crease"));
            let k = parts
                .crease_position(edge)
                .unwrap_or_else(|| unreachable!());
            parts.creases[k].kind = CreaseKind::Flat(Letter::Valley);
            parts
        };
        let landed = |parts: SpatialParts| match parts.normalise(None) {
            Ok(Normalised::Flat {
                state,
                rebase: None,
            }) => state,
            other => panic!("{other:?}"),
        };
        let plain = landed(unfolded(state.parts()));
        assert_eq!(plain.view(), state.parts().view);
        assert_eq!(
            plain.view().rotation.to_bits(),
            state.parts().view.rotation.to_bits()
        );

        // Stage 1–4's (30, 0, 40), (0, 0, 150) and (0, 20, 0), re-expressed
        // in the table's angles.
        for g in [
            turn(30.0, 40.0, 0.0),
            turn(0.0, 150.0, 0.0),
            turn(0.0, 0.0, -20.0),
        ] {
            let tilted = state.turned_3d(g).unwrap_or_else(|e| panic!("{e}"));
            let flat = landed(unfolded(tilted.parts()));
            assert_eq!(flat.view(), tilted.parts().face_on_view(), "{g:?}");
            // The paper is the untilted landing's: only the view and the
            // step, one further for the turn, differ.
            let mut parts = flat.parts().clone();
            assert_eq!(parts.step, plain.step() + 1, "{g:?}");
            parts.view = plain.view();
            parts.step = plain.step();
            assert_eq!(&parts, plain.parts(), "{g:?}");
        }
    }
}
