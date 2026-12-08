#!/usr/bin/env node
/**
 * Fails fast, with what to do, when the native tools the web build needs are missing.
 *
 * apps/web's `predev`/`prebuild`/`pretest`/`pretypecheck` hooks compile the Rust engines
 * with wasm-pack before anything else runs. Without Rust or wasm-pack that step dies deep
 * inside the first `wasm-pack build` with `sh: wasm-pack: command not found`, which says
 * nothing about why or how to fix it. This runs first and says both.
 *
 * Only presence is checked: rustup reads rust-toolchain.toml and installs the pinned
 * compiler and wasm32 target on first use, so a present `cargo` is enough.
 */
import { spawnSync } from 'node:child_process';

function has(command) {
  const result = spawnSync(command, ['--version'], {
    stdio: 'ignore',
    shell: process.platform === 'win32',
  });
  return result.status === 0;
}

const missing = [];
if (!has('cargo')) missing.push('Rust (cargo, installed through rustup)');
if (!has('wasm-pack')) missing.push('wasm-pack');

if (missing.length > 0) {
  console.error(
    [
      '',
      'Ori Studio compiles its Rust engines to WebAssembly before it starts, and this',
      'machine is missing:',
      ...missing.map((tool) => `  - ${tool}`),
      '',
      'Install everything it needs with:',
      '  npm run setup',
      '',
      'or run the app in Docker instead, with nothing but Docker installed:',
      '  docker compose up web',
      '',
      'See "Getting Started" in README.md.',
      '',
    ].join('\n')
  );
  process.exit(1);
}
