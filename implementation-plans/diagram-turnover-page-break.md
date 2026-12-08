# Turn Over and Rotate on the ribbon at page breaks

## Goal

Place a turn between steps on consecutive stacked or facing pages on the longer visible section of ribbon.

## Approach

Measure each section along the laid-out curve, from the picture to the paper edge. Use the existing glyph placement and clearance rules on the chosen section. Keep the printed symbol and its selection target together in document order.

## Affected Areas

Diagram page layout, ribbon geometry, the Pages view and its regression tests.

## Checklist

- [x] Reproduce both the outgoing and incoming placements in tests.
- [x] Place the glyph and its selection target on the chosen page.
- [x] Run web validation and the diagram corpus.
- [x] Apply the same rule at the spine and outer page turns in the facing-pages layout.
- [x] Cover Turn Over and Rotate on both layouts, including placement near a paper edge.
- [x] Validate the facing-pages change against the web suite and diagram corpus.
