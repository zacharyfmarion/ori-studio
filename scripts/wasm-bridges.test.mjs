import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  cacheKey,
  chainedScripts,
  crateClosure,
  expandScript,
  includedPaths,
  planUnits,
  staleUnits,
} from './wasm-bridges.mjs';

const generated = 'apps/web/src/generated';

const scripts = {
  'build:wasm': 'npm run build:a-wasm && npm run build:detect-wasm && npm run build:rf',
  'build:a-wasm':
    'wasm-pack build ../../crates/a-wasm --target web --out-dir ../../apps/web/src/generated/a-wasm',
  'build:detect-wasm':
    'wasm-pack build ../../crates/detect-wasm --target web --out-dir ../../apps/web/src/generated/detect-wasm && npm run gen:defaults',
  'gen:defaults':
    'cargo run -q --manifest-path ../../Cargo.toml -p detect --bin emit > src/generated/defaults.ts.tmp && mv src/generated/defaults.ts.tmp src/generated/defaults.ts',
  'build:rf': 'node ../../scripts/build-reference-finder.mjs',
};

test('reads build:wasm as a chain of npm scripts, and nothing else', () => {
  assert.deepEqual(chainedScripts(scripts['build:wasm'], 'build:wasm'), [
    'build:a-wasm',
    'build:detect-wasm',
    'build:rf',
  ]);
  assert.throws(
    () => chainedScripts('npm run a && wasm-pack build x', 'build:wasm'),
    /wasm-pack build x/
  );
  assert.throws(() => chainedScripts(undefined, 'build:wasm'), /no script build:wasm/);
});

test('expands every npm script a command runs, with its pre and post hooks', () => {
  const withHooks = {
    ...scripts,
    'pregen:defaults': 'echo before',
    'postbuild:detect-wasm': 'echo after',
  };
  const expanded = expandScript('build:detect-wasm', withHooks);
  assert.match(expanded, /^wasm-pack build \.\.\/\.\.\/crates\/detect-wasm/);
  assert.match(expanded, /\( echo before && cargo run .* -p detect /);
  assert.match(expanded, / && echo after$/);
  assert.throws(() => expandScript('loop', { loop: 'npm run loop' }), /runs itself/);
  assert.throws(() => expandScript('build:x', {}), /no script build:x/);
});

test('plans each unit from what its command builds and writes', () => {
  const [a, detect, rf] = planUnits(scripts);
  assert.deepEqual(a, {
    name: 'build:a-wasm',
    command: scripts['build:a-wasm'],
    crateDirs: ['crates/a-wasm'],
    packages: [],
    referenceFinder: false,
    outputs: [`${generated}/a-wasm`],
  });
  assert.deepEqual(detect.crateDirs, ['crates/detect-wasm']);
  assert.deepEqual(detect.packages, ['detect']);
  // The generator's temporary file is the same output as the file it is renamed to.
  assert.deepEqual(detect.outputs, [`${generated}/defaults.ts`, `${generated}/detect-wasm`]);
  assert.equal(rf.referenceFinder, true);
  assert.deepEqual(rf.outputs, [
    `${generated}/reference-finder`,
    'artifacts/reference-finder-node',
  ]);
});

test('refuses a unit whose inputs or outputs it cannot name', () => {
  const plan = (command) => planUnits({ 'build:wasm': 'npm run build:new', 'build:new': command });
  assert.throws(
    () => plan('esbuild src/x.ts --outfile=src/generated/x.js'),
    /cannot tell what it reads/
  );
  assert.throws(
    () => plan('wasm-pack build ../../crates/new --target web'),
    /cannot tell what it writes/
  );
});

test('every unit the real build:wasm runs is one this script understands', () => {
  const real = JSON.parse(
    readFileSync(new URL('../apps/web/package.json', import.meta.url), 'utf8')
  );
  const units = planUnits(real.scripts);
  assert.deepEqual(
    units.map((unit) => unit.name),
    chainedScripts(real.scripts['build:wasm'], 'build:wasm')
  );
  for (const unit of units) {
    assert.ok(unit.outputs.length, unit.name);
    assert.ok(unit.referenceFinder || unit.crateDirs.length || unit.packages.length, unit.name);
  }
});

const root = '/repo';
const pkg = (name, dependencies = []) => ({
  name,
  manifest_path: `${root}/crates/${name}/Cargo.toml`,
  dependencies: dependencies.map(([dep, kind = null]) => ({
    name: dep,
    kind,
    path: dep === 'serde' ? undefined : `${root}/crates/${dep}`,
  })),
});

test('follows path dependencies, normal and build, but not dev', () => {
  const packages = [
    pkg('a-wasm', [['core'], ['serde'], ['bench', 'dev']]),
    pkg('core', [['geometry'], ['codegen', 'build']]),
    pkg('geometry'),
    pkg('codegen'),
    pkg('bench'),
    pkg('detect', [['geometry']]),
  ];
  const unit = { name: 'build:a-wasm', crateDirs: ['crates/a-wasm'], packages: [] };
  assert.deepEqual(crateClosure(unit, packages, root), [
    'crates/a-wasm',
    'crates/codegen',
    'crates/core',
    'crates/geometry',
  ]);
  const generator = { name: 'build:detect', crateDirs: [], packages: ['detect'] };
  assert.deepEqual(crateClosure(generator, packages, root), ['crates/detect', 'crates/geometry']);
  assert.throws(
    () => crateClosure({ name: 'build:x', crateDirs: ['crates/x'], packages: [] }, packages, root),
    /not a workspace crate's directory/
  );
  assert.throws(
    () => crateClosure({ name: 'build:x', crateDirs: [], packages: ['x'] }, packages, root),
    /not a workspace crate/
  );
});

test('resolves include paths relative to the file, or to the crate for CARGO_MANIFEST_DIR', () => {
  const source = `
    const A: &str = include_str!("../resources/a.txt");
    const B: &[u8] = include_bytes!(
        "../../../tests/fixtures/b.fold"
    );
    const C: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/data/c.json"));
    include!("generated.rs");
  `;
  assert.deepEqual(includedPaths('crates/core/src/lib.rs', source, 'crates/core'), [
    'crates/core/resources/a.txt',
    'tests/fixtures/b.fold',
    'crates/core/data/c.json',
    'crates/core/src/generated.rs',
  ]);
});

test('reuses a unit only on an exact fingerprint with every output present', () => {
  const units = planUnits(scripts);
  const fingerprints = new Map(units.map((unit) => [unit.name, `print-${unit.name}`]));
  const manifest = {
    units: {
      'build:a-wasm': { fingerprint: 'print-build:a-wasm' },
      'build:detect-wasm': { fingerprint: 'print-old' },
      // build:rf was never recorded.
    },
  };
  const reasons = (exists) =>
    staleUnits(units, fingerprints, manifest, exists).map(([unit, reason]) => [unit.name, reason]);
  assert.deepEqual(
    reasons(() => true),
    [
      ['build:a-wasm', null],
      ['build:detect-wasm', 'inputs changed'],
      ['build:rf', 'not in the restored build'],
    ]
  );
  assert.deepEqual(reasons((path) => path !== `${generated}/a-wasm`)[0], [
    'build:a-wasm',
    `${generated}/a-wasm is missing`,
  ]);
});

test('the cache key changes with any one unit', () => {
  const prints = new Map([
    ['build:a', '1'],
    ['build:b', '2'],
  ]);
  assert.equal(cacheKey(prints), cacheKey(new Map(prints)));
  assert.notEqual(cacheKey(prints), cacheKey(new Map([...prints, ['build:b', '3']])));
});
