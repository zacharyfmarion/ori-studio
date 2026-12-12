# Contributing to Ori Studio

Thanks for your interest in Ori Studio — a workspace for designing and analyzing
origami, built on Rust/WebAssembly engines and a shared web + desktop frontend.
Contributions are welcome, whether that's testing, filing a good bug report, or
writing code.

## Ways to contribute

You don't need to write code to help.

- **Test it and report what breaks.** The fastest way to help right now. File a
  [bug report](https://github.com/zacharyfmarion/ori-studio/issues/new/choose)
  or drop it in the [Discord](https://discord.gg/9q836Wq6Q8) `#feedback` forum.
  A screenshot or a sample `.ori` file makes almost every report actionable.
- **Suggest a feature.** Open a
  [feature request](https://github.com/zacharyfmarion/ori-studio/issues/new/choose).
  Describe what you're trying to *do* — the underlying goal matters more than a
  specific solution.
- **Write code.** The rest of this guide is for you.

For questions and general discussion, the [Discord](https://discord.gg/9q836Wq6Q8)
is faster than a GitHub issue. What's planned, in progress, and shipped lives on
the [public roadmap](https://github.com/users/zacharyfmarion/projects/1).

## Before you start on code

- **For anything non-trivial, open an issue first** (or comment on an existing
  one) so we can agree on the approach before you invest time. Small, obvious
  fixes can go straight to a PR.
- **This is a port.** Much of the engine is a faithful port of existing origami
  tools — [Oriedita](https://oriedita.github.io/),
  [TreeMaker](https://langorigami.com/article/treemaker/), and
  [Box Pleating Studio](https://bpstudio.abstreamace.com/). If you're touching
  parser, serializer, optimizer, feasibility, geometry, or crease-pattern
  behavior, **read [`PORTING.md`](PORTING.md) first.** We match the reference
  implementation's behavior rather than substituting a simpler algorithm.
- **[`AGENTS.md`](AGENTS.md) is the deep engineering guide** — repository layout,
  architectural rules, per-area testing expectations, and common patterns. It's
  written for AI agents but applies to everyone. Read it before a substantial
  change.

## Development setup

### Prerequisites

- **[Node.js 22](https://nodejs.org/)** (`npm ci` for a clean install)
- **Rust**, installed with [rustup](https://rustup.rs/). `rust-toolchain.toml`
  pins the compiler version, the WebAssembly target, and the
  `rustfmt` and `clippy` components, and rustup installs them on first use:

  ```sh
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
  ```

- **[`wasm-pack`](https://rustwasm.github.io/wasm-pack/)**, which compiles the
  Rust engines to WebAssembly, at the version pinned in
  `scripts/wasm-pack.json` (run from the repo root):

  ```sh
  cargo install wasm-pack --locked --version "$(node -p "require('./scripts/wasm-pack.json').version")"
  ```

- For the desktop app only, your platform's
  [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/) (on
  macOS, `xcode-select --install`).

[Emscripten](https://emscripten.org/) is optional: without it, the
ReferenceFinder engine is downloaded prebuilt instead of compiled.

### Run the app

```sh
npm ci               # install web/desktop dependencies
npm run dev:web      # run the web app at http://localhost:5173
npm run dev:desktop  # run the Tauri desktop app
```

`npm run dev:web` builds before it serves. Its `predev` hook builds the
simulator package and compiles every Rust engine to WebAssembly, then starts
Vite. The first run takes a few minutes. Later runs repeat the build, so every
start waits on it even when no Rust has changed. Use this command for the first
run, and whenever you are not sure the built engines match the source.

### Start faster when no Rust has changed

To skip the build and start Vite alone:

```sh
npm --workspace @treemaker/web run dev --ignore-scripts
```

This serves the WebAssembly that is already in `apps/web/src/generated/`; it
rebuilds nothing. Those files are build outputs and are not tracked, so a fresh
clone has none until `npm run dev:web` has run once.

After you change a crate, rebuild its bridge before you trust what you see in
the browser, for example:

```sh
npm --workspace @treemaker/web run build:oristudio-cp-wasm  # one bridge
npm --workspace @treemaker/web run build:wasm               # all of them
```

The same goes for `packages/origami-simulator`, which the web app loads from its
build output: run `npm --workspace @treemaker/web run build:simulator` after
changing it. A stale engine passes lint, typecheck and the unit tests, so
nothing tells you it is stale.

AI agents start the server this way too, through `scripts/dev-server.sh start`.
It runs Vite alone on port 5224, detached from the terminal, and is stopped with
`scripts/dev-server.sh stop`. See
[The dev server outlives the tooling](AGENTS.md#the-dev-server-outlives-the-tooling)
in `AGENTS.md`.

### Run the web app in Docker (optional)

If you would rather not install the prerequisites, Docker with Compose can run
the web app instead, at <http://localhost:5173>. Use the wrapper script rather
than plain `docker compose`; it gives each checkout, worktrees included, its own
project:

```sh
docker/compose.sh up web
```

The desktop app needs the prerequisites above and runs natively, since a
container can only run its Linux build.

What to expect:

- **First start.** It compiles every Rust engine and takes a while: 11 to 15
  minutes on an Apple Silicon Mac. Until the `VITE … ready` line appears in
  the logs, the browser shows "the page isn't working".
- **Later starts.** Only the engines whose code changed are rebuilt, so a
  restart with nothing changed takes about 10 seconds.
- **Image.** It is between 3.5 and 5 GB, depending on the machine. Checkouts on
  the same toolchain share one image; a branch that changes `docker/Dockerfile`
  or a toolchain pin gets its own, built automatically. Old ones are listed by
  `docker images ori-studio-dev` and removed with `docker rmi`.

Use one setup per checkout, either Docker or the host commands above, and never
both at once. The container records which engines it has built in
`apps/web/src/generated/.wasm-bridges.json`, and a host build does not update
that record. If you have built on the host and want to go back to the container,
delete that file first so the container rebuilds everything.

Several checkouts:

- **A second checkout at the same time** needs another port:
  `ORI_WEB_PORT=5174 docker/compose.sh up web`. Its first start runs for 7 to 8
  minutes even though the compiled crates come from a shared cache, because the
  WebAssembly optimizer runs again for every engine.
- **Different dependencies.** Checkouts share their npm dependencies. If their
  `package-lock.json` files differ, give one its own with
  `ORI_PRIVATE_NODE_MODULES=1`, on every `docker/compose.sh` command for that
  checkout.
- **Disk.** Each checkout keeps its own build volume, about 2 GB. Before
  deleting a worktree, run `docker/compose.sh down -v` in it to remove that
  volume.
- **Folder names.** The project is named after the checkout's folder, so two
  checkouts in folders with the same name share one project and replace each
  other's container. Give them different folder names.

See the [README](README.md#getting-started) for using the published crates and CLI.

## Making a change

1. **Fork** the repo and create a branch off `main`.
2. Make your change, keeping it focused — one logical change per PR.
3. **Add tests** near the behavior you changed: inline unit tests for small
   engine logic, crate integration tests for public flows, oracle parity tests
   for parity-sensitive behavior, and fixtures for new file-format cases.
4. **Run the checks that cover what you touched** (see below).
5. Open a pull request against `main`.

### Running checks

Run the smallest set that covers your change, and mention anything you skipped
and why. CI runs the full set regardless.

Run the formatting commands from the repository root after `npm ci`.

```sh
npm run format        # apply formatting to your working tree
npm run format:check  # report formatting differences
```

Both commands run rustfmt across the Cargo workspace. Prettier covers changed
JavaScript, TypeScript, CSS, HTML, YAML, package manifests and TypeScript configs.
It checks files changed since your branch split from `origin/main`, including
staged, unstaged and new files. To choose a different base, pass a commit or
ref, for example `npm run format:check -- HEAD` for uncommitted work.
Pass `-- --all` to either command to include unchanged source files as well.
CI checks the entire formatting scope on every run.
The root Prettier config also works with editor integrations. The exclusions
in `.prettierignore` protect upstream snapshots, generated output and fixtures.

Rust engine:

```sh
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Web frontend:

```sh
npm run lint:web
npm run typecheck:web
npm run test:web
npm run build:web        # when wasm bindings, bundling, or routing may be affected
```

Desktop shell:

```sh
npm run check:desktop
```

WASM bridge:

```sh
wasm-pack build crates/treemaker-wasm --target bundler
wasm-pack test --node crates/treemaker-wasm
```

Parity-sensitive engine work (optimizer, file format, feasibility, geometry)
should also run the C++ oracle parity tests — see [`AGENTS.md`](AGENTS.md#build-commands).

## Coding standards

- **Rust:** 2024 edition, `rustfmt` defaults. Library code propagates typed
  errors — avoid `unwrap()`, `expect()`, and `panic!()` outside tests or
  genuinely unreachable invariants. If a TreeMaker operation isn't ported yet,
  return `TreeError::UnsupportedOperation` rather than inventing a nearby result.
- **Web / Tauri:** keep the Tauri shell thin (native menus, dialogs, packaging);
  product logic belongs in shared frontend or engine code. Reuse existing UI
  primitives, theme tokens, and store slices before adding new ones.
- **Commits:** clear, present-tense messages explaining the *why*. Keep unrelated
  changes out of the same PR.

## Pull requests

- Target `main`. Draft PRs are welcome while work is in progress.
- Describe what changed and why, and note which checks you ran.
- Make sure CI passes. The main jobs are `web-client` (formatting, web lint,
  typecheck, the production build and browser checks), `web-tests` (the web
  unit tests) and `native-oracle` (Rust format, clippy, workspace tests, and
  C++ oracle parity). Match your local validation to the surface you changed.
- A maintainer will review. Expect some back-and-forth on parity-sensitive
  changes — matching the reference implementation is the priority.

## Licensing

Ori Studio is licensed under **GPL-2.0-or-later** because it includes a direct
Rust port of TreeMaker's GPL model code. By contributing, you agree that your
contributions are licensed under the same terms. See
[`LICENSING.md`](LICENSING.md) for the full licensing guide, including optimizer
backend notes and the dependency inventory. Do not add dependencies or vendored
code whose license is incompatible with GPL-2.0-or-later.

## Code of conduct

Be respectful and constructive. This is a small community built around a shared
love of origami and the tools that make it — assume good faith, keep discussion
civil, and help newcomers. Harassment or hostility isn't welcome.

---

Not sure where to start or whether an idea fits? Ask in the
[Discord](https://discord.gg/9q836Wq6Q8) — happy to point you at something.
