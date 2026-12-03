# Origami diagram software page

## Goal

Help a folder searching for origami diagram software see what Ori Studio can produce, read a finished diagram, and open the Diagram workspace to make their own.

## Approach

Use `/origami-diagrams/` for the public page. The existing `/diagram` route opens the workspace. Give the page its own search title, description, heading and crawlable PDF links through the existing localized site registry. Link it from the landing page's Diagram section and the site footer.

Lead with artwork from the crane export. Show the boat, box and crane alongside Star Garland’s pentagonal crease pattern and the Kawasaki Rose draft’s 3D collapse. Label the draft and give each PDF its step and page counts. Use the box demo to explain how a Fold sequence, a posed 3D view, annotations and page layout fit together. Keep the layout and copy in a site component so both the live route and the prerender pick up revisions.

## Affected Areas

- Web site pages, homepage, localization and page-view analytics
- Public PDF examples and lightweight previews
- Site registry and prerender tests

## Checklist

- [x] Inspect the talk, verify the selected PDFs, and resolve the workspace URL.
- [x] Build the page, publish the example assets and connect discovery links.
- [x] Translate the copy and verify crawlable routes, metadata and downloads.
- [x] Review the page at desktop and phone sizes and prepare the review link.
