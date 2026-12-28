//! A digest of the `fs1` keys of every flat state the flat campaign lands
//! (`implementation-plans/fold-3d-folds.md`, "Bridge, wire, fingerprints":
//! flat states never reach the 3D state's `fs1` code, so every flat `fs1`,
//! saved `expect`, card cache and Diagram link stays valid).
//!
//! The sample is `oristudio-fold`'s campaign digest's (`tests/random.rs`):
//! four seeds of 400 sequences, 12 steps each, up to 160 faces. A change that
//! must leave flat fingerprints alone prints the same digest as the build
//! before it:
//! `cargo test -p oristudio-fold-wasm --release --test fs1_flat_digest -- --ignored --nocapture`.

#![cfg(not(target_arch = "wasm32"))]

use std::hash::{DefaultHasher, Hash, Hasher};

use oristudio_fold::random::{Outcome, Sequence};
use oristudio_fold_wasm::canonical::canonical_keys;

#[test]
#[ignore = "prints a digest to compare between builds; run with --release --ignored"]
fn flat_fs1_digest() {
    let mut hasher = DefaultHasher::new();
    let mut states = 0;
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
                // The digest is taken over the keys sorted, as `lib/keyDigest`
                // takes `fs1`.
                let mut keys = canonical_keys(state);
                keys.sort_unstable();
                keys.hash(&mut hasher);
                states += 1;
            }
        }
    }
    eprintln!("{states} flat states, fs1 digest {:016x}", hasher.finish());
}
