//! A digest of every flat scene the larger random campaign reaches
//! (`tests/random.rs`, `campaign_digest`'s sequences): each landed or viewed
//! state's scene serialized as the bridge sends it, so a change meant to
//! leave flat scenes alone (the 3D state's `spatial` block, which a flat
//! scene leaves out) prints the same digest as the build before it:
//! `cargo test -p oristudio-fold --release --features kernel --test scene_digest -- --ignored --nocapture`.

use std::hash::{DefaultHasher, Hash, Hasher};

use oristudio_fold::random::{Outcome, Sequence};

#[test]
#[ignore = "prints a digest to compare between builds; run with --release --ignored"]
fn flat_scene_digest() {
    let mut hasher = DefaultHasher::new();
    let (mut scenes, mut bytes) = (0usize, 0usize);
    for seed in 2..6u64 {
        for sequence in 0..400u64 {
            let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ sequence;
            let drawn = Sequence::new(named, 12, 160).unwrap_or_else(|e| panic!("{e}"));
            for step in drawn {
                let state = match &step.outcome {
                    Outcome::Landed(folded) => &folded.state,
                    Outcome::Viewed(state) => state,
                    Outcome::Refused(_) => continue,
                };
                let json = serde_json::to_string(&state.scene()).unwrap_or_else(|e| panic!("{e}"));
                bytes += json.len();
                json.hash(&mut hasher);
                scenes += 1;
            }
        }
    }
    eprintln!(
        "{scenes} flat scenes, {bytes} bytes, digest {:016x}",
        hasher.finish()
    );
}
