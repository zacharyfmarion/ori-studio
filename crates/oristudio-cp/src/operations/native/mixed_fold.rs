//! Complete one interior vertex by inserting a crease and freeing the fold on a picked ray.
use std::f64::consts::{FRAC_PI_2, PI};

use crate::checks_spatial::{
    Quat, VertexFan, closure_product, crease_quat, incident_lines_at, is_interior_vertex,
    quat_conj, quat_mul, vertex_closure_residual, vertex_link_verdict,
};
use crate::geometry::{FoldDirection, LineSegment, Point};
use crate::model::{CreasePatternModel, crease_fold_angle};
use crate::operations::arrangement::add_crease_with_resolved_style;
use crate::solve_k::solve_fan_at;
use crate::solve_spatial::{
    CandidateStopTargets, ClosureCompletion, completion_ray, push_gap_completions, stop_candidates,
};
use crate::{
    CLOSURE_RESIDUAL_BAR_DEGREES, CommandError, CommandPreview, CreasePatternCommand,
    MixedFoldPreview, Result, nearest_line_segment, required_points, selection_distance,
};

#[derive(Clone, Copy)]
struct Root {
    adjusted: f64,
    added: ClosureCompletion,
}

#[derive(Default)]
struct Roots {
    isolated: Vec<Root>,
    has_family: bool,
}

// Half-angle roots of a cos(h) + b sin(h) = 0 on the storable closed interval.
// Both full folds are meaningful even though their rotation matrices coincide.
fn half_angle_roots(a: f64, b: f64, tolerance: f64) -> Vec<f64> {
    if a.hypot(b) <= tolerance {
        return Vec::new();
    }
    let base = (-a).atan2(b);
    [-PI, 0.0, PI]
        .into_iter()
        .map(|offset| base + offset)
        .filter(|h| h.abs() <= FRAC_PI_2 + 1e-13)
        .map(|h| h.clamp(-FRAC_PI_2, FRAC_PI_2))
        .collect()
}

/// For one gap the inverse product is C cos(h) + S sin(h). Each basis is the
/// inverse ordered product at one value of the adjustable crease's half angle.
struct Gap<'a> {
    fan: &'a VertexFan,
    index: usize,
    c: Quat,
    s: Quat,
}

impl Gap<'_> {
    fn readings(&self, h: f64) -> Vec<Root> {
        let (sin, cos) = h.sin_cos();
        let coord = |a: f64, b: f64| a * cos + b * sin;
        let (c, s) = (self.c, self.s);
        let w = coord(c.0, s.0);
        if w < -1e-12 {
            return Vec::new();
        }
        let mut readings = Vec::new();
        push_gap_completions(
            &mut readings,
            self.fan,
            self.index,
            w.max(0.0),
            [coord(c.1, s.1), coord(c.2, s.2), coord(c.3, s.3)],
        );
        readings
            .into_iter()
            .map(|added| Root {
                adjusted: (2.0 * h).to_degrees(),
                added,
            })
            .collect()
    }

    fn solve(&self, roots: &mut Roots) {
        // Products of n unit quaternions accumulate roundoff. Use that scale
        // for rank loss, rather than the much wider closure acceptance bar.
        let eps = 16.0 * f64::EPSILON * self.fan.creases.len() as f64;
        if self.c.3.hypot(self.s.3) > eps {
            for h in half_angle_roots(self.c.3, self.s.3, eps) {
                roots.isolated.extend(self.readings(h));
            }
            return;
        }

        // Planarity holds throughout. Eligibility of each oriented ray can
        // change only at a full fold, a vanishing axis, or a gap boundary.
        let (c, s) = (self.c, self.s);
        let mut cuts = vec![-FRAC_PI_2, 0.0, FRAC_PI_2];
        for (a, b) in [(c.0, s.0), (c.1, s.1), (c.2, s.2)] {
            cuts.extend(half_angle_roots(a, b, eps));
        }
        for i in [self.index, (self.index + 1) % self.fan.creases.len()] {
            let (y, x) = self.fan.creases[i].0.sin_cos();
            cuts.extend(half_angle_roots(x * c.2 - y * c.1, x * s.2 - y * s.1, eps));
        }
        cuts.sort_by(f64::total_cmp);
        cuts.dedup_by(|a, b| (*a - *b).abs() < 1e-13);
        let interiors: Vec<_> = cuts
            .windows(2)
            .map(|p| self.readings(f64::midpoint(p[0], p[1])))
            .collect();
        roots.has_family |= interiors.iter().any(|r| !r.is_empty());
        for (i, h) in cuts.into_iter().enumerate() {
            for root in self.readings(h) {
                let connected = i
                    .checked_sub(1)
                    .and_then(|j| interiors.get(j))
                    .into_iter()
                    .chain(interiors.get(i))
                    .flatten()
                    .any(|r| r.added.rho_degrees.signum() == root.added.rho_degrees.signum());
                if !connected {
                    roots.isolated.push(root);
                }
            }
        }
    }
}

fn find_roots(fan: &VertexFan, picked: usize) -> Roots {
    let basis = |angle| {
        let mut creases = fan.creases.clone();
        creases[picked].1 = angle;
        quat_conj(closure_product(&creases))
    };
    let (mut c, mut s) = (basis(0.0), basis(PI));
    let mut roots = Roots::default();
    for (index, &(theta, rho)) in fan.creases.iter().enumerate().rev() {
        Gap { fan, index, c, s }.solve(&mut roots);
        // Moving the gap one place backwards cyclically rotates its product.
        let shift = |p, r| {
            let q = crease_quat(theta, r);
            quat_mul(quat_conj(q), quat_mul(p, q))
        };
        c = shift(c, if index == picked { 0.0 } else { rho });
        s = shift(s, if index == picked { PI } else { rho });
    }
    roots
}

struct Edit {
    adjusted: LineSegment,
    added: LineSegment,
    self_crossing: bool,
}

struct Report {
    line: usize,
    vertex: Point,
    before: LineSegment,
    edits: Vec<Edit>,
    has_family: bool,
    unavailable: Option<&'static str>,
}

fn solve(model: &CreasePatternModel, cmd: &CreasePatternCommand) -> Result<Report> {
    let points = required_points(cmd, 2)?;
    let radius = selection_distance(cmd);
    let (line, before) = nearest_line_segment(model, points[1], radius)?;
    let vertex = if before.a.distance(points[0]) <= before.b.distance(points[0]) {
        before.a
    } else {
        before.b
    };
    let mut report = Report {
        line,
        vertex,
        before: before.clone(),
        edits: Vec::new(),
        has_family: false,
        unavailable: None,
    };
    let solve_fan = solve_fan_at(model, vertex);
    let picked = solve_fan.sources.iter().position(|&id| id == line);
    // The first pick identifies a particular vertex. A nearby endpoint on a
    // different crease must never silently substitute its own vertex.
    if vertex.distance(points[0]) > crate::geometry::Epsilon::UNKNOWN_1EN6 {
        report.unavailable = Some("MixedIncident");
        return Ok(report);
    }
    let Some(picked) = picked else {
        report.unavailable = Some("MixedIncident");
        return Ok(report);
    };
    if !is_interior_vertex(&incident_lines_at(model, vertex)) {
        report.unavailable = Some("BoundaryVertex");
        return Ok(report);
    }
    if solve_fan.unsplit_junction {
        report.unavailable = Some("Indeterminate");
        return Ok(report);
    }
    if solve_fan.unknown_positions().iter().any(|&i| i != picked) {
        report.unavailable = Some("TooManyUnknowns");
        return Ok(report);
    }
    let fan = VertexFan {
        point: vertex,
        creases: solve_fan
            .creases
            .iter()
            .map(|&(t, r)| (t, r.unwrap_or_default()))
            .collect(),
        indeterminate: None,
    };
    let roots = find_roots(&fan, picked);
    report.has_family = roots.has_family;
    let rays: Vec<_> = roots
        .isolated
        .iter()
        .map(|r| completion_ray(vertex, r.added, 1.0))
        .collect();
    let stops = stop_candidates(
        model,
        &rays,
        CandidateStopTargets {
            auxiliary: cmd.payload.stop_on_auxiliary.unwrap_or(false),
        },
    );
    let mut ran_off = false;
    let mut undecided_zero = false;
    for ((root, ray), stop) in roots.isolated.into_iter().zip(rays).zip(stops) {
        let Some(stop) = stop else {
            ran_off = true;
            continue;
        };
        let added = ray.with_b(stop.at);
        let adjusted = before.with_signed_fold_angle(root.adjusted);
        let Some(adjusted_degrees) = crease_fold_angle(&adjusted) else {
            undecided_zero = true;
            continue;
        };
        let Some(new_degrees) = crease_fold_angle(&added) else {
            continue;
        };
        if new_degrees == 0.0 {
            continue;
        }
        let mut completed = fan.clone();
        completed.creases[picked].1 = adjusted_degrees.to_radians();
        let bearing = (added.b.y - vertex.y).atan2(added.b.x - vertex.x);
        completed.creases.push((bearing, new_degrees.to_radians()));
        completed.creases.sort_by(|a, b| a.0.total_cmp(&b.0));
        let duplicate = report.edits.iter().any(|edit| {
            edit.adjusted == adjusted
                && crease_fold_angle(&edit.added) == Some(new_degrees)
                && edit.added.b.distance(added.b) < crate::geometry::Epsilon::UNKNOWN_1EN6
        });
        if !duplicate
            && vertex_closure_residual(&completed).to_degrees() <= CLOSURE_RESIDUAL_BAR_DEGREES
        {
            report.edits.push(Edit {
                adjusted,
                added,
                self_crossing: vertex_link_verdict(&completed).self_intersects(),
            });
        }
    }
    if report.edits.is_empty() {
        report.unavailable = Some(if report.has_family {
            "MixedFamily"
        } else if ran_off {
            "RunsOffThePaper"
        } else if undecided_zero {
            "MixedUndecidedZero"
        } else {
            "MixedNoSolution"
        });
    }
    Ok(report)
}

pub(crate) fn preview(
    model: &CreasePatternModel,
    cmd: &CreasePatternCommand,
    preview: &mut CommandPreview,
) -> Result<()> {
    if cmd.payload.points.len() < 2 {
        return Ok(());
    }
    let report = solve(model, cmd)?;
    preview.unavailable = report.unavailable.map(str::to_owned);
    preview.candidate_count = Some(report.edits.len());
    if let Some(edit) = report
        .edits
        .get(cmd.payload.candidate_index.unwrap_or_default())
    {
        preview
            .segments
            .extend([edit.adjusted.clone(), edit.added.clone()]);
        preview.points.push(report.vertex);
        preview.candidate_contradicts_hint =
            Some(report.before.fold_direction_hint.is_some_and(|hint| {
                Some(hint) != FoldDirection::from_line_color(edit.adjusted.color)
            }));
        preview.mixed_fold = Some(MixedFoldPreview {
            adjusted_line_id: report.line + 1,
            previous_degrees: crease_fold_angle(&report.before),
            additional_family: report.has_family,
            self_crossing: edit.self_crossing,
        });
    }
    Ok(())
}

pub(crate) fn apply(model: &mut CreasePatternModel, cmd: &CreasePatternCommand) -> Result<usize> {
    let report = solve(model, cmd)?;
    let edit = report
        .edits
        .get(cmd.payload.candidate_index.unwrap_or_default())
        .ok_or_else(|| CommandError::InvalidInput {
            operation: cmd.operation,
            message: report
                .unavailable
                .unwrap_or("mixed fold candidate index out of range")
                .to_owned(),
        })?;
    model.line_segments[report.line] = edit.adjusted.clone();
    add_crease_with_resolved_style(model, edit.added.clone());
    Ok(1 + usize::from(edit.adjusted != report.before))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geometry::LineColor;
    use crate::{
        CreasePatternCommandPayload, CreasePatternDocument, OperationId, execute_command,
        preview_command,
    };

    fn waterbomb() -> CreasePatternModel {
        crate::io::fold::import_fold_document(
            &serde_json::from_str(include_str!(
                "../../../../../tests/fixtures/fold-angle/valid-waterbomb-vertex.fold"
            ))
            .unwrap(),
        )
        .unwrap()
    }

    fn command(vertex: Point, picked: &LineSegment) -> CreasePatternCommand {
        CreasePatternCommand::new(OperationId::VertexAddCreaseAdjustFold).with_payload(
            CreasePatternCommandPayload {
                points: vec![vertex, crate::geometry::mid_point(picked.a, picked.b)],
                // Ensure even a solved full fold bypasses the free-draw pen.
                active_fold_magnitude_degrees: Some(23.0),
                ..Default::default()
            },
        )
    }

    #[test]
    fn repairs_all_thirty_missing_and_adjustable_pairs_at_storage_precision() {
        let original = waterbomb();
        let vertex = original.line_segments[0].a;
        for missing in 0..6 {
            for picked in (0..6).filter(|i| *i != missing) {
                let mut model = original.clone();
                let old = model.line_segments[picked].clone();
                let cmd = command(vertex, &old);
                model.line_segments[picked] = old.with_line_color(LineColor::None);
                let lost = model.line_segments.remove(missing);
                let mut doc = CreasePatternDocument {
                    crease_pattern: model,
                    ..Default::default()
                };
                let solved = preview_command(&doc, cmd.clone()).unwrap();
                let count = solved.candidate_count.unwrap();
                let mut restored = false;
                for index in 0..count {
                    let mut cmd = cmd.clone();
                    cmd.payload.candidate_index = Some(index);
                    let shown = preview_command(&doc, cmd.clone()).unwrap();
                    let [adjusted, added] = shown.segments.as_slice() else {
                        panic!("expected two preview segments");
                    };
                    assert_eq!(shown.mixed_fold.unwrap().previous_degrees, None);
                    let old_fold = crease_fold_angle(&old).unwrap();
                    let missing_fold = crease_fold_angle(&lost).unwrap();
                    if (crease_fold_angle(adjusted).unwrap() - old_fold).abs() < 1e-5
                        && (crease_fold_angle(added).unwrap() - missing_fold).abs() < 1e-5
                        && added.b.distance(lost.b) < 1e-4
                    {
                        restored = true;
                    }
                    let mut applied = doc.clone();
                    execute_command(&mut applied, cmd).unwrap();
                    let fan = crate::checks_spatial::vertex_fan_at(&applied.crease_pattern, vertex);
                    assert!(fan.indeterminate.is_none());
                    assert!(
                        vertex_closure_residual(&fan).to_degrees() < CLOSURE_RESIDUAL_BAR_DEGREES
                    );
                }
                assert!(restored, "missing {missing} adjusting {picked}: {solved:?}");
                let unchanged = doc.clone();
                let mut invalid = cmd;
                invalid.payload.candidate_index = Some(count);
                assert!(execute_command(&mut doc, invalid).is_err());
                assert_eq!(doc, unchanged);
            }
        }
    }

    #[test]
    fn distinguishes_a_continuous_choice_from_a_ray_overlapping_an_existing_crease() {
        let build = |angles: &[f64]| VertexFan {
            point: Point::new(0.0, 0.0),
            indeterminate: None,
            creases: angles.iter().map(|a| (a.to_radians(), 0.0)).collect(),
        };
        let open = find_roots(&build(&[0., 60., 120.]), 0);
        assert!(open.has_family);
        assert!(open.isolated.is_empty());
        let occupied = find_roots(&build(&[0., 60., 180.]), 0);
        assert!(!occupied.has_family);
        assert!(occupied.isolated.is_empty());
    }

    #[test]
    fn rotating_the_paper_and_reversing_segment_endpoints_preserves_the_branches() {
        let mut model = waterbomb();
        model.line_segments.remove(1);
        let vertex = model.line_segments[0].a;
        let angles = |model: &CreasePatternModel, vertex| {
            let report = solve(model, &command(vertex, &model.line_segments[0])).unwrap();
            let mut folds: Vec<_> = report
                .edits
                .iter()
                .map(|e| {
                    (
                        crease_fold_angle(&e.adjusted).unwrap(),
                        crease_fold_angle(&e.added).unwrap(),
                    )
                })
                .collect();
            folds.sort_by(|a, b| a.0.total_cmp(&b.0));
            folds
        };
        let expected = angles(&model, vertex);
        assert_eq!(expected.len(), 3);
        let rotate = |p: Point| {
            let (s, c) = 0.71_f64.sin_cos();
            Point::new(p.x * c - p.y * s, p.x * s + p.y * c)
        };
        for line in &mut model.line_segments {
            *line = line.with_a(rotate(line.b)).with_b(rotate(line.a));
        }
        assert_eq!(angles(&model, rotate(vertex)), expected);
    }

    #[test]
    fn small_nonzero_planarity_coefficients_still_select_isolated_roots() {
        let fan = VertexFan {
            point: Point::new(0., 0.),
            creases: vec![(0., 0.), (PI, 0.)],
            indeterminate: None,
        };
        // A small tilt of the zero-half-angle basis. The other basis has an
        // in-plane axis, so only ±180° can pass planarity in this gap.
        let mut roots = Roots::default();
        Gap {
            fan: &fan,
            index: 0,
            c: (1.0, 0.0, 0.0, 1e-10),
            s: (0.0, 0.0, 1.0, 0.0),
        }
        .solve(&mut roots);
        assert!(!roots.has_family);
        assert_eq!(roots.isolated.len(), 2);
        assert!(roots.isolated.iter().all(|r| r.adjusted.abs() == 180.0));
    }

    #[test]
    fn refuses_an_unpicked_unknown_or_an_open_ray_without_mutating() {
        let mut model = waterbomb();
        let vertex = model.line_segments[0].a;
        let cmd = command(vertex, &model.line_segments[0]);
        model.line_segments.remove(1);
        model.line_segments[1] = model.line_segments[1].with_line_color(LineColor::None);
        assert_eq!(
            solve(&model, &cmd).unwrap().unavailable,
            Some("TooManyUnknowns")
        );
        model.line_segments[1] = waterbomb().line_segments[2].clone();
        model.line_segments.retain(|s| s.color != LineColor::Black0);
        assert_eq!(
            solve(&model, &cmd).unwrap().unavailable,
            Some("RunsOffThePaper")
        );
    }
}
