# Consistent code formatting

## Goal

Give contributors one way to apply formatting locally and check the same rules in CI.

## Approach

Keep the pinned Rust formatter. Pin Prettier for JavaScript, TypeScript, CSS, HTML
and project configuration. Adopt it as files change so contributors can review
formatting alongside the files they edit.

## Affected Areas

Root npm tooling, editor configuration, the web CI job and the contributor guide.

## Checklist

- [x] Identify existing conventions and protect generated, vendored and fixture files.
- [x] Wire the local format and check commands into the contributor workflow and CI.
- [x] Verify change detection, exclusions, write mode and check mode.
