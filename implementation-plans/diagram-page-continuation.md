# Diagram flow across page breaks

## Goal

Let readers follow a ribbon down through consecutive PDF pages. New diagrams use this flow. Saved diagrams keep the printed-spread layout their authors saw.

## Approach

Add a page setting with separate creation and legacy values. Use the existing diagram reader, writer, page planner and ribbon geometry for the editor and exports. Keep an absent flow choice absent when resaving a legacy diagram. Reflect packed box positions on pages starting at the right. The preceding page’s actual last band determines the side, including when it uses a saved arrangement. Preserve the exact inputs to saved spread arrangement signatures.

## Affected Areas

The diagram document, page layout, Page inspector, translations, analytics and compatibility tests.

## Checklist

- [x] Persist the choice and expose it in the Page inspector.
- [x] Connect flows across the bottom and top edges with matching reading directions.
- [x] Check saved layouts, file round trips, the inspector and exported pages.
- [x] Run the web checks and private diagram corpus.
