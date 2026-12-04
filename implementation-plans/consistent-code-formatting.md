# Consistent code formatting

## Goal

Give contributors one way to apply formatting locally and check the same rules in CI.

## Approach

Keep the pinned Rust formatter. Pin Prettier for JavaScript, TypeScript, CSS, HTML
and project configuration. Format the existing source in one commit and
check the full tree in CI. Contributors can format just their edits locally.

## Affected Areas

Root npm tooling, editor configuration, the web CI job and the contributor guide.

## Checklist

- [x] Identify existing conventions and protect generated, vendored and fixture files.
- [x] Wire the local format and check commands into the contributor workflow and CI.
- [x] Verify change detection, exclusions, write mode and check mode.
- [x] Format all eligible source files and validate the resulting baseline.
