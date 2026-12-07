//! Turn over and Rotate on a 3D state (`implementation-plans/fold-3d-folds.md`,
//! "UX", "Turn over and Rotate"): they stay stored view steps, and on a 3D
//! state they turn its home camera, as a model is turned over in the hands.
//!
//! The view is the camera a 3D state is shown from at rest, the same [`View`]
//! a flat state keeps outside its model frame: turned over (seen from −z) and
//! rotated about z. Nothing the gate derives reads it (Edit's admission, the
//! placement, the planes and their checks are all in the model frame), so a
//! view step keeps every derived fact and only the view and the step change,
//! as `State::turn_over_about` and `State::rotate` do for a flat state. The
//! orbit a pane adds is relative to this camera and never stored.

use std::sync::Arc;

use crate::turn::TurnAxis;
use crate::view::View;

use super::SpatialState;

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
}

#[cfg(test)]
mod tests {
    use oristudio_geometry::Line;

    use super::*;
    use crate::fold::PlainFold;
    use crate::pattern::{CreaseKind, Letter};
    use crate::refusal::Side;
    use crate::sheet::Sheet;
    use crate::spatial::{FoldAngle, Pose, SideOrder, SpatialParts};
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
        assert_eq!(scene.view, turned.parts().view);
        assert!(scene.flipped);
    }
}
