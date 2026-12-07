# Smoother ribbon exits on stacked pages

## Goal

Let the ribbon start its turn toward the next PDF page under the last model while keeping both ends of the page break aligned.

## Approach

Relax the final spline point within the last picture on a stacked page that continues. Keep the exit position and tangent, step placements, and saved diagram settings. Use the same curve for the editor and PDF export.

## Affected Areas

Flow ribbon geometry and its tests.

## Checklist

- [x] Implement and test the rounded exit on both sides.
- [x] Compare exported crane pages and verify existing diagrams with the corpus.
