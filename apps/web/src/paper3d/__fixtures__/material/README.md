# 3D render-model fixtures with material

The six cases the example builds for the folder above (all but
`minimal_repro`, which it folds over `--source`), emitted by today's kernel, which
adds `material` (each face's sheet points and folded positions, shared by
rendering and spreading). The spatial mesh (`spatialMaterialMesh`) needs it,
so the core's CPU queries and screen index (`spatialScreenIndex.test.ts`) test
against these. The folder above predates `material` and is left as it is for
the tests that read it.

## Regenerating

```sh
cargo run -p oristudio-cp --release --example fold3d_render_model -- \
    --out apps/web/src/paper3d/__fixtures__/material
```

The same example, the only producer; nothing here is hand-written.
