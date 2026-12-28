#!/usr/bin/env node
/**
 * CI's wasm build: rebuild only the units whose inputs changed.
 *
 * `build:wasm` (apps/web/package.json) builds every wasm unit in turn — the wasm-pack
 * bridges and ReferenceFinder — and in CI that takes about seven minutes, five of them
 * `wasm-opt`. The Actions cache used to skip it only when nothing at all had changed, so a
 * pull request touching one crate rebuilt all nine units. This script fingerprints each
 * unit from exactly what it reads and rebuilds only the units whose fingerprint differs
 * from the build the cache restored.
 *
 *   node scripts/wasm-bridges.mjs key     print `key=<hash of every unit's fingerprint>`
 *   node scripts/wasm-bridges.mjs build   rebuild the stale units and record what was built
 *
 * A unit's fingerprint covers:
 *   - the toolchain as it reports itself (`rustc -Vv`, cargo, wasm-pack, em++, node) and
 *     the environment variables that change Rust codegen;
 *   - SHARED_INPUTS: the workspace manifest and lock, the toolchain pin, the Tauri crate's
 *     manifest (a workspace member), and the CI files that run this build;
 *   - the unit's command, with every `npm run` it chains expanded, pre/post hooks included;
 *   - every tracked file of the crates the command names and of their path dependencies
 *     (normal and build, for any target), from `cargo metadata`;
 *   - every file an `include_str!`, `include_bytes!` or `include!` in those crates names
 *     outside them (today only `#[cfg(test)]` code does, but a release build would read
 *     one that was not);
 *   - for ReferenceFinder, its vendored sources, build script and Emscripten pin.
 *
 * A stale `.wasm` passes every check CI runs (see "No tracked build outputs" in ci.yml),
 * so a unit is reused only on an exact match of its fingerprint, and its outputs are
 * deleted before it is rebuilt. The record of what was built is MANIFEST, saved in the
 * cache with the outputs it describes.
 *
 * What the script can read, and so what a unit must look like: `build:wasm` is a chain
 * of `npm run <script>`, and each script names the crates it builds as `crates/<dir>`
 * paths or `-p <package>` arguments, and what it writes as `src/generated/<name>` paths
 * (ReferenceFinder's script excepted, by name). A unit the script cannot read fails the
 * build with a message saying so, rather than being fingerprinted on too little.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB_WORKSPACE = '@treemaker/web';
const GENERATED = 'apps/web/src/generated';
export const MANIFEST = `${GENERATED}/.wasm-bridges.json`;
const MANIFEST_VERSION = 1;

/** Inputs every unit reads: a change to any of these rebuilds all of them. */
export const SHARED_INPUTS = [
  'Cargo.toml',
  'Cargo.lock',
  'rust-toolchain.toml',
  '.cargo',
  'apps/tauri/src-tauri/Cargo.toml',
  '.github/workflows/ci.yml',
  '.github/actions/setup-web',
  '.github/actions/build-wasm',
  '.github/actions/install-wasm-pack',
  '.github/actions/install-emsdk',
  'scripts/wasm-bridges.mjs',
];

/** Environment variables that change what rustc emits. */
const CODEGEN_ENV =
  /^(RUSTFLAGS|CARGO_ENCODED_RUSTFLAGS|CARGO_INCREMENTAL|CARGO_PROFILE_\w+|CARGO_BUILD_\w+|CARGO_TARGET_\w+)$/;

/** ReferenceFinder is C++ built by a script, so what it reads and writes is named here. */
const REFERENCE_FINDER = {
  command: /\bscripts\/build-reference-finder\.mjs\b/,
  inputs: [
    'third_party/reference-finder',
    'scripts/build-reference-finder.mjs',
    'scripts/reference-finder-emsdk.json',
  ],
  outputs: [`${GENERATED}/reference-finder`, 'artifacts/reference-finder-node'],
};

/** `npm run a && npm run b` → `['a', 'b']`. */
export function chainedScripts(command, name) {
  if (command === undefined) throw new Error(`apps/web/package.json has no script ${name}`);
  return command.split('&&').map((part) => {
    const match = /^\s*npm run (\S+)\s*$/.exec(part);
    if (!match) {
      throw new Error(`${name} must be a chain of \`npm run <script>\`, but has "${part.trim()}"`);
    }
    return match[1];
  });
}

/**
 * The command `npm run <name>` executes: the script with every `npm run` inside it
 * replaced by what that runs, and with npm's pre/post hooks around each.
 */
export function expandScript(name, scripts, running = []) {
  if (running.includes(name)) throw new Error(`npm script ${name} runs itself`);
  const command = scripts[name];
  if (command === undefined) throw new Error(`apps/web/package.json has no script ${name}`);
  const inner = [...running, name];
  const expand = (script) =>
    scripts[script] === undefined ? [] : [expandScript(script, scripts, inner)];
  const body = command.replace(
    /\bnpm run (\S+)/g,
    (_, script) => `( ${expandScript(script, scripts, inner)} )`
  );
  return [...expand(`pre${name}`), body, ...expand(`post${name}`)].join(' && ');
}

/**
 * The units `build:wasm` runs, each with the crates its command names (as directories
 * under `crates/` and as `-p` packages) and the outputs it writes.
 */
export function planUnits(scripts) {
  return chainedScripts(scripts['build:wasm'], 'build:wasm').map((name) => {
    const command = expandScript(name, scripts);
    const crateDirs = [...command.matchAll(/(?:^|[\s/])crates\/([\w-]+)/g)].map(
      (match) => `crates/${match[1]}`
    );
    const packages = [...command.matchAll(/(?:^|\s)(?:-p|--package)\s+([\w-]+)/g)].map(
      (match) => match[1]
    );
    const referenceFinder = REFERENCE_FINDER.command.test(command);
    const outputs = new Set(referenceFinder ? REFERENCE_FINDER.outputs : []);
    for (const match of command.matchAll(/\bsrc\/generated\/([^\s/'"]+)/g)) {
      outputs.add(`${GENERATED}/${match[1].replace(/\.tmp$/, '')}`);
    }
    if (!crateDirs.length && !packages.length && !referenceFinder) {
      throw new Error(
        `build:wasm runs ${name}, and scripts/wasm-bridges.mjs cannot tell what it reads:\n  ${command}`
      );
    }
    if (!outputs.size) {
      throw new Error(
        `build:wasm runs ${name}, and scripts/wasm-bridges.mjs cannot tell what it writes:\n  ${command}`
      );
    }
    return {
      name,
      command,
      crateDirs: [...new Set(crateDirs)].sort(),
      packages: [...new Set(packages)].sort(),
      referenceFinder,
      outputs: [...outputs].sort(),
    };
  });
}

/**
 * Every workspace crate a unit compiles: the ones it names and their path dependencies
 * (normal and build, any target), as repository-relative directories. `packages` is
 * `cargo metadata --no-deps` output, whose path dependencies carry absolute paths.
 */
export function crateClosure(unit, packages, root = repoRoot) {
  const toRepo = (path) => relative(root, path).split(sep).join('/');
  const byDir = new Map(packages.map((pkg) => [toRepo(dirname(pkg.manifest_path)), pkg]));
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
  const pending = [...unit.crateDirs];
  for (const name of unit.packages) {
    const pkg = byName.get(name);
    if (!pkg) throw new Error(`${unit.name} builds -p ${name}, which is not a workspace crate`);
    pending.push(toRepo(dirname(pkg.manifest_path)));
  }
  const dirs = new Set();
  while (pending.length) {
    const dir = pending.pop();
    if (dirs.has(dir)) continue;
    const pkg = byDir.get(dir);
    if (!pkg) {
      throw new Error(`${unit.name} reads ${dir}, which is not a workspace crate's directory`);
    }
    dirs.add(dir);
    for (const dep of pkg.dependencies) {
      if (dep.path && dep.kind !== 'dev') pending.push(toRepo(dep.path));
    }
  }
  return [...dirs].sort();
}

const INCLUDE =
  /\binclude(?:_str|_bytes)?!\s*\(\s*(concat!\s*\(\s*env!\s*\(\s*"CARGO_MANIFEST_DIR"\s*\)\s*,\s*)?"([^"]+)"/g;

/**
 * Repository-relative paths the `include_str!`/`include_bytes!`/`include!` calls in one
 * Rust source file name: relative to the file, or to its crate for `CARGO_MANIFEST_DIR`.
 */
export function includedPaths(file, source, crateDir) {
  return [...source.matchAll(INCLUDE)].map((match) =>
    posix.normalize(posix.join(match[1] ? crateDir : posix.dirname(file), match[2]))
  );
}

const within = (file, dir) => file === dir || file.startsWith(`${dir}/`);

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

/** Hash of the given repository files' paths and contents. */
function digestFiles(files) {
  const hash = createHash('sha256');
  for (const file of [...new Set(files)].sort()) {
    const path = resolve(repoRoot, file);
    hash.update(`${file}\0${existsSync(path) ? sha256(readFileSync(path)) : 'missing'}\n`);
  }
  return hash.digest('hex');
}

function run(command, args) {
  try {
    return execFileSync(command, args, { cwd: repoRoot, encoding: 'utf8' }).trim();
  } catch (error) {
    // Recorded rather than fatal: a unit that needs the tool fails loudly when it builds.
    return `${command}: ${error.code ?? 'failed'}`;
  }
}

/** The toolchain, as it reports itself, and the environment that changes codegen. */
function toolchain() {
  return [
    run('rustc', ['-Vv']),
    run('cargo', ['-V']),
    run('wasm-pack', ['--version']),
    run('em++', ['--version']).split('\n')[0],
    `node ${process.version}`,
    ...Object.keys(process.env)
      .filter((name) => CODEGEN_ENV.test(name))
      .sort()
      .map((name) => `${name}=${process.env[name]}`),
  ].join('\n');
}

/** Each unit's fingerprint, by name. */
export function fingerprintUnits(units) {
  const tracked = execFileSync('git', ['ls-files', '-z'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean);
  const under = (dirs) => tracked.filter((file) => dirs.some((dir) => within(file, dir)));
  const { packages } = JSON.parse(
    execFileSync('cargo', ['metadata', '--no-deps', '--format-version', '1'], {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
  );
  const shared = sha256(`${toolchain()}\n${digestFiles(under(SHARED_INPUTS))}`);
  return new Map(
    units.map((unit) => {
      const crates = crateClosure(unit, packages);
      const files = under(crates);
      for (const file of files.filter((file) => file.endsWith('.rs'))) {
        const crate = crates.find((dir) => within(file, dir));
        for (const path of includedPaths(
          file,
          readFileSync(resolve(repoRoot, file), 'utf8'),
          crate
        )) {
          if (!crates.some((dir) => within(path, dir))) files.push(path);
        }
      }
      if (unit.referenceFinder) files.push(...under(REFERENCE_FINDER.inputs));
      return [unit.name, sha256(`${shared}\n${unit.command}\n${digestFiles(files)}`)];
    })
  );
}

/** The cache key: every unit's fingerprint at once. */
export function cacheKey(fingerprints) {
  return sha256([...fingerprints].map(([name, print]) => `${name}=${print}`).join('\n'));
}

function readManifest() {
  try {
    const manifest = JSON.parse(readFileSync(resolve(repoRoot, MANIFEST), 'utf8'));
    if (manifest.version === MANIFEST_VERSION && manifest.units) return manifest;
  } catch {
    // No record restored, or an unreadable one: every unit is rebuilt.
  }
  return { version: MANIFEST_VERSION, units: {} };
}

function writeManifest(manifest) {
  const path = resolve(repoRoot, MANIFEST);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
}

function remove(path) {
  rmSync(resolve(repoRoot, path), { recursive: true, force: true });
}

/**
 * Which units to rebuild: those whose recorded fingerprint differs, or whose outputs are
 * not all present. Returns `[unit, reason]` pairs, `reason` null for a unit to reuse.
 */
export function staleUnits(units, fingerprints, manifest, exists) {
  return units.map((unit) => {
    const recorded = manifest.units[unit.name];
    if (!recorded) return [unit, 'not in the restored build'];
    if (recorded.fingerprint !== fingerprints.get(unit.name)) return [unit, 'inputs changed'];
    const missing = unit.outputs.find((output) => !exists(output));
    if (missing) return [unit, `${missing} is missing`];
    return [unit, null];
  });
}

function build() {
  const scripts = JSON.parse(
    readFileSync(resolve(repoRoot, 'apps/web/package.json'), 'utf8')
  ).scripts;
  const units = planUnits(scripts);
  const fingerprints = fingerprintUnits(units);
  const manifest = readManifest();

  // Outputs of units build:wasm no longer runs, so nothing can import a build of a
  // bridge that no longer exists.
  for (const [name, recorded] of Object.entries(manifest.units)) {
    if (units.some((unit) => unit.name === name)) continue;
    console.log(`${name}: no longer built; removing ${recorded.outputs.join(', ')}`);
    recorded.outputs.forEach(remove);
    delete manifest.units[name];
  }

  const plan = staleUnits(units, fingerprints, manifest, (path) =>
    existsSync(resolve(repoRoot, path))
  );
  for (const [unit, reason] of plan)
    console.log(`${unit.name}: ${reason ? `rebuild (${reason})` : 'reused'}`);

  for (const [unit, reason] of plan) {
    if (!reason) continue;
    // Deleted first, and the record dropped, so an interrupted build can never leave old
    // outputs behind that look current.
    for (const output of new Set([
      ...unit.outputs,
      ...(manifest.units[unit.name]?.outputs ?? []),
    ])) {
      remove(output);
    }
    delete manifest.units[unit.name];
    writeManifest(manifest);

    const started = Date.now();
    console.log(`::group::${unit.name}`);
    const steps = [['npm', ['--workspace', WEB_WORKSPACE, 'run', unit.name]]];
    // The `--node` variant links ReferenceFinder for Node, which CI's precrease cross-check
    // runs. It belongs to this unit so that reusing the unit reuses it too.
    if (unit.referenceFinder)
      steps.push(['node', ['scripts/build-reference-finder.mjs', '--node']]);
    for (const [command, args] of steps) {
      const result = spawnSync(command, args, {
        cwd: repoRoot,
        stdio: 'inherit',
        // CI must never ship ReferenceFinder's upstream binary in place of a source build.
        env: { ...process.env, REFERENCE_FINDER_FORCE_SOURCE: '1' },
      });
      if (result.status !== 0) {
        console.log('::endgroup::');
        throw new Error(
          `${unit.name}: \`${command} ${args.join(' ')}\` exited ${result.status ?? result.signal}`
        );
      }
    }
    console.log('::endgroup::');
    const missing = unit.outputs.find((output) => !existsSync(resolve(repoRoot, output)));
    if (missing) throw new Error(`${unit.name} built, but did not write ${missing}`);
    manifest.units[unit.name] = { fingerprint: fingerprints.get(unit.name), outputs: unit.outputs };
    writeManifest(manifest);
    console.log(`${unit.name}: built in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  }
  writeManifest(manifest);
}

function key() {
  const scripts = JSON.parse(
    readFileSync(resolve(repoRoot, 'apps/web/package.json'), 'utf8')
  ).scripts;
  const fingerprints = fingerprintUnits(planUnits(scripts));
  for (const [name, print] of fingerprints) console.error(`${name}: ${print.slice(0, 16)}`);
  console.log(`key=${cacheKey(fingerprints)}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command] = process.argv.slice(2);
  try {
    if (command === 'key') key();
    else if (command === 'build') build();
    else throw new Error('Usage: node scripts/wasm-bridges.mjs (key|build)');
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
