//! Faces where they lie on the sheet, read once to find the ones under each
//! of many points: a state's, for every face of a pattern read after it.
//!
//! [`crate::State::face_at`] answers the same question for one point, by a
//! scan of every face.

use oristudio_geometry::convex;

use crate::index::BoxIndex;
use crate::numerics::TOL;
use crate::pattern::Face;

type Point = [f64; 2];

pub(crate) struct SheetFaces {
    polygons: Vec<Vec<Point>>,
    boxes: BoxIndex,
}

impl SheetFaces {
    pub(crate) fn of(faces: &[Face], vertices: &[Point]) -> SheetFaces {
        let polygons: Vec<Vec<Point>> = faces
            .iter()
            .map(|f| f.ring.iter().map(|v| vertices[v.index()]).collect())
            .collect();
        let boxes = polygons
            .iter()
            .map(|ring| convex::bounding_box(ring))
            .collect();
        SheetFaces {
            polygons,
            boxes: BoxIndex::new(boxes),
        }
    }

    pub(crate) fn len(&self) -> usize {
        self.polygons.len()
    }

    /// A face's corners, by its position.
    pub(crate) fn polygon(&self, face: usize) -> &[Point] {
        &self.polygons[face]
    }

    /// The middle of each face, by position.
    pub(crate) fn middles(&self) -> impl Iterator<Item = Option<Point>> + '_ {
        self.polygons.iter().map(|ring| convex::centroid(ring))
    }

    /// The one face, by position, that holds `p` by more than the tolerance;
    /// None on a crease, or off the paper.
    pub(crate) fn at(&self, p: Point) -> Option<usize> {
        let mut hits = self.near(p, TOL);
        let first = hits.next()?;
        hits.next().is_none().then_some(first)
    }

    /// Every face, by position, that `p` lies in or within the tolerance of:
    /// on a crease, the two on either side of it.
    pub(crate) fn touching(&self, p: Point) -> Vec<usize> {
        self.near(p, -TOL).collect()
    }

    /// The faces that hold `p` by more than `margin`.
    fn near(&self, p: Point, margin: f64) -> impl Iterator<Item = usize> + '_ {
        self.boxes
            .query(&[p[0], p[1], p[0], p[1]], TOL)
            .into_iter()
            .filter(move |&f| convex::contains_point(&self.polygons[f], p, margin))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pattern::VertexId;

    /// The unit square cut into a grid of `n` by `n` squares.
    fn grid(n: u32) -> SheetFaces {
        let at = |x: u32, y: u32| VertexId(y * (n + 1) + x);
        let vertices: Vec<Point> = (0..=n)
            .flat_map(|y| {
                (0..=n).map(move |x| [f64::from(x) / f64::from(n), f64::from(y) / f64::from(n)])
            })
            .collect();
        let faces: Vec<Face> = (0..n * n)
            .map(|k| {
                let (x, y) = (k % n, k / n);
                Face {
                    id: crate::FaceId(k),
                    ring: vec![at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)],
                    parent: None,
                    born: 0,
                }
            })
            .collect();
        SheetFaces::of(&faces, &vertices)
    }

    #[test]
    fn a_point_is_in_one_face_on_two_or_off_the_paper() {
        let faces = grid(4);
        assert_eq!(faces.at([0.3, 0.6]), Some(9));
        assert_eq!(faces.touching([0.3, 0.6]), vec![9]);
        assert_eq!(faces.at([0.25, 0.6]), None);
        assert_eq!(faces.touching([0.25, 0.6]), vec![8, 9]);
        assert_eq!(faces.touching([0.25, 0.5]), vec![4, 5, 8, 9]);
        assert_eq!(faces.touching([0.0, 0.1]), vec![0]);
        assert_eq!(faces.at([1.2, 0.6]), None);
        assert!(faces.touching([1.2, 0.6]).is_empty());
    }

    #[test]
    fn every_middle_is_in_its_own_face() {
        let faces = grid(7);
        for (k, middle) in faces.middles().enumerate() {
            assert_eq!(middle.and_then(|p| faces.at(p)), Some(k));
        }
    }
}
