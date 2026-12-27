# Snap to every crossing

## Goal

A line being drawn should snap to any place two lines cross. A user reported
that it sometimes does not where a crease crosses an aux line.

## Cause

Snapping knew line ends, points and grid points, as in Oriedita. A crossing is
one of those only if a line is cut there. When a crease crosses an aux line only
the aux line is cut, so that cut is the single point at the crossing. Two things
left crossings without one:

1. **Delete Extra Vertices** joined the aux line back up at every crossing. It
   has done so since v0.6.1, when it began merging aux lines
   ([delete-extra-vertices-aux-lines.md](delete-extra-vertices-aux-lines.md)).
   Upstream never merges them.
2. **Paste** places lines without cutting anything, and so do Flip and Rotate
   under Crease Pattern ▸ Transform Selection. Upstream cuts after a paste. The
   Move and Copy tools do cut, as upstream's do.

## Approach

- **Kernel:** `SweepPass::Auxiliary` counts the lines that run through a vertex
  as well as those that end there, so an aux line stays cut where a crease
  crosses it. Every other extra vertex on it still goes.
- **Web:** the point snap also offers crossings that have no vertex. Insert
  Vertex already worked this way (`nearestCpJunctionTarget`); now every tool
  that puts a point somewhere does. This is what mends patterns already saved
  without their cuts, and the second cause.
- A tool that asks what is already there keeps to real vertices, as before. That
  is one that picks a vertex (Delete Vertex), the line to cut (Draw Point), or
  the lines its guide runs over (Delete Intersecting, Alternate MV): moved onto
  a crossing, a guide would run along the aux line instead of beside it.
- With vertex snapping off, a click near such a crossing still picks the crease,
  in the tools whose first click takes either.
- Two lines cross only if each has an end clearly on either side of the other,
  by the kernel's weld distance. Rounding leaves many ends a hair past the line
  they stop at. It also leaves creases drawn one along the other a hair apart,
  which 252 of 647 real files have: each such pair "crosses" somewhere along its
  length, and would have snapped there.

Not done here: cutting lines when they are pasted, flipped or rotated. A paste
lands just beside the original, to be moved into place, so cutting it there
would leave stray vertices behind. It wants its own decision about when to cut.

## Affected Areas

- `crates/oristudio-cp/src/operations/arrangement.rs`: the aux pass.
- `apps/web/src/lib/creasePatternViewport.ts`: the crossing search, bounded by
  the nearest vertex already found.
- `apps/web/src/cp-workspace/tools/predicates.ts`: which tools use it.
- `apps/web/src/cp-workspace/picking/pointerSnaps.ts`: the tools that take a
  point or a line on their first click read a crossing as a point.
- `PORTING.md`: both divergences.

## Checklist

- [x] Reproduced in the kernel, in the web snapping code and in the app
- [x] Aux lines keep their cut at a crossing
- [x] Drawing snaps to a crossing that has no vertex
- [x] Tests for both, failing on the old code
- [x] Checked in the app, before and after
- [x] Reviewed; the guide tools and Draw Point put back on real vertices
- [x] Draft PR
