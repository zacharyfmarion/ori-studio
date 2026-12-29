/**
 * A crease pattern folded in 3D by the kernel, for a script that prepares a picture of one:
 * the folded state the `G` key computes, with the kernel's own placement and layer order.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { readFoldDocument } from '../osf-fold-projection.mjs';
import { REPO } from './web-app-modules.mjs';

/**
 * Fold the pattern with the kernel and return its `Folded3dRenderModel`.
 *
 * `source` is an `.osf` project, or a `.fold` or `.cp` crease pattern; `document` and
 * `component` say which pattern of a project or a canvas, and `solution` which layer order,
 * counted from 1.
 *
 * Shelling out to the example rather than reimplementing anything: the fold, the
 * placement and the layer ordering are all `oristudio-cp`, and the one command
 * that emits a render model already exists. `--release` because a debug build of
 * the census is minutes rather than seconds on a model this size.
 */
export function foldWithKernel(options) {
  const scratch = mkdtempSync(join(tmpdir(), 'kernel-fold-'));
  try {
    const pattern = patternFile(options, scratch);
    const json = execFileSync(
      'cargo',
      [
        'run',
        '--quiet',
        '--release',
        '-p',
        'oristudio-cp',
        '--example',
        'fold3d_render_model',
        '--',
        '--source',
        pattern,
        '--solution',
        String(options.solution),
      ],
      { cwd: REPO, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }
    );
    return JSON.parse(json);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** The file to fold: a `.cp` as it is, or the pattern taken out of a project or a document. */
function patternFile({ source, document, component }, scratch) {
  if (extname(source).toLowerCase() === '.cp') {
    if (component !== null) throw new Error('--component is for an .osf or a .fold, not a .cp');
    return resolve(source);
  }
  const path = join(scratch, 'pattern.fold');
  writeFileSync(path, JSON.stringify(readFoldDocument(source, { document, component })));
  return path;
}
