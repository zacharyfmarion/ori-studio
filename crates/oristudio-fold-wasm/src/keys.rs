//! An op's keys, checked before it is read
//! (`implementation-plans/fold-3d-folds.md`, "Bridge, wire, fingerprints").
//!
//! serde skips a key a struct does not have, so without this a `.wasm` built
//! before a field existed would read an op that has it as if it had not: a
//! stale build would fold an angled step flat without a word. So every op's
//! own keys are checked against the keys this build reads for its kind (and
//! its form, for a swivel), and a key it does not know is the caller's
//! mistake, `invalid_input`: a stored step a newer build wrote never reaches
//! here, since the document reader locks it, so only a stale bridge or a
//! tool's slip can send one.
//!
//! The keys an op may carry are the document's own for its kind
//! (`OP_KEYS` in `apps/web/src/fold/document/foldSequenceFile.ts`, including
//! the ones it stores for the client alone, a `cp-jump`'s `source` and an
//! older rabbit ear's `ridge`, which replay never reads) and the tools'
//! additions this bridge reads (`side` beside a model line, a fold's
//! `placement` and `closure`, a swivel's `valleyPicks`). Only an op's own
//! keys are checked, not those of the objects inside it.
//!
//! A key whose value is `null` or `undefined` is no key: JavaScript spreads
//! leave such keys, and serde reads them as absent.

use serde::de::{Deserializer, IgnoredAny, MapAccess, Visitor};
use serde::{Deserialize, de};

use crate::wire::BridgeError;

/// An op's own keys and its kind, read without their values.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct OpKeys {
    /// `kind`, when it is a string.
    pub kind: Option<String>,
    /// A swivel's `via`, when it is a string.
    pub via: Option<String>,
    /// Every key whose value is neither `null` nor `undefined`.
    pub keys: Vec<String>,
}

impl<'de> Deserialize<'de> for OpKeys {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<OpKeys, D::Error> {
        struct Keys;

        impl<'de> Visitor<'de> for Keys {
            type Value = OpKeys;

            fn expecting(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                formatter.write_str("an op: an object with a `kind`")
            }

            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<OpKeys, A::Error> {
                let mut keys = OpKeys::default();
                while let Some(key) = map.next_key::<String>()? {
                    let present = match key.as_str() {
                        "kind" | "via" => {
                            let value = map.next_value::<Option<Text>>()?;
                            let text = value.as_ref().and_then(|text| text.0.clone());
                            if key == "kind" {
                                keys.kind = text;
                            } else {
                                keys.via = text;
                            }
                            value.is_some()
                        }
                        _ => map.next_value::<Option<IgnoredAny>>()?.is_some(),
                    };
                    if present {
                        keys.keys.push(key);
                    }
                }
                Ok(keys)
            }
        }

        deserializer.deserialize_map(Keys)
    }
}

/// A value that is a string, or anything else (read as none).
struct Text(Option<String>);

impl<'de> Deserialize<'de> for Text {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Text, D::Error> {
        struct Any;

        impl<'de> Visitor<'de> for Any {
            type Value = Text;

            fn expecting(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                formatter.write_str("any value")
            }

            fn visit_str<E: de::Error>(self, value: &str) -> Result<Text, E> {
                Ok(Text(Some(value.to_string())))
            }

            fn visit_string<E: de::Error>(self, value: String) -> Result<Text, E> {
                Ok(Text(Some(value)))
            }

            fn visit_unit<E: de::Error>(self) -> Result<Text, E> {
                Ok(Text(None))
            }

            fn visit_bool<E: de::Error>(self, _: bool) -> Result<Text, E> {
                Ok(Text(None))
            }

            fn visit_i64<E: de::Error>(self, _: i64) -> Result<Text, E> {
                Ok(Text(None))
            }

            fn visit_u64<E: de::Error>(self, _: u64) -> Result<Text, E> {
                Ok(Text(None))
            }

            fn visit_f64<E: de::Error>(self, _: f64) -> Result<Text, E> {
                Ok(Text(None))
            }

            fn visit_seq<A: de::SeqAccess<'de>>(self, mut seq: A) -> Result<Text, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(Text(None))
            }

            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Text, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(Text(None))
            }
        }

        deserializer.deserialize_any(Any)
    }
}

/// A fold along a line's keys, as every op along one has them.
const ALONG_LINE: &[&str] = &["kind", "line", "moving", "seed"];

/// The tools' additions to a fold's motion this bridge reads (`wire::Motion`).
const TOOL_MOTION: &[&str] = &["side", "placement", "closure"];

/// The keys this build reads for an op of `kind` (a swivel's by its
/// `via`), in groups; none for a kind it does not know, which serde refuses
/// on its own.
fn known(kind: &str, via: Option<&str>) -> Option<&'static [&'static [&'static str]]> {
    Some(match kind {
        // A valley or mountain, its 3D fields among them (`wire::PlainOp`).
        "valley" | "mountain" => &[ALONG_LINE, TOOL_MOTION, &["landing", "angle", "on", "up"]],
        // Its 3D field and its chosen layers (`wire::PrecreaseOp`).
        "precrease" => &[
            ALONG_LINE,
            TOOL_MOTION,
            &["direction", "extent", "on", "layers"],
        ],
        "unfold" | "refold" => &[
            &["kind", "crease", "direction", "moving", "seed"],
            TOOL_MOTION,
        ],
        "turn" => &[&["kind", "axis"]],
        "rotate" => &[&["kind", "rotate"]],
        // A 3D turn of the home camera (`implementation-plans/fold-3d-hold-still.md`).
        "rotate-3d" => &[&["kind", "turn"]],
        // `source` is the client's alone: replay reads the stored text.
        // `heldAt` is the face a first import holds still
        // (`implementation-plans/hold-still-face.md`, build decision 12);
        // `turnedOver`, the side the Layer order dialog showed it from
        // (`implementation-plans/fold-import-dialog-side.md`).
        "cp-jump" => &[&[
            "kind",
            "cpJson",
            "orderJson",
            "origin",
            "source",
            "turnDeg",
            "turnedOver",
            "heldAt",
            "up",
            "spatial",
        ]],
        "adjust-order" => &[&["kind", "orderJson"]],
        // The new lists are written only when a step adds lines
        // (`implementation-plans/fold-collapse-new-creases.md`), the held
        // point by every step made since Hold still
        // (`implementation-plans/fold-collapse-hold-still.md`).
        "collapse" => &[&[
            "kind",
            "creases",
            "newCreases",
            "newMarks",
            "heldAt",
            "orderJson",
        ]],
        "inside-reverse" | "outside-reverse" | "open-sink" | "closed-sink" | "unsink" => {
            &[ALONG_LINE, &["plane", "side"]]
        }
        "crimp" => &[ALONG_LINE, &["plane", "side", "second", "crimp"]],
        "tuck" => &[
            ALONG_LINE,
            &["plane", "side", "direction", "target", "additionalTargets"],
        ],
        "squash" => &[&[
            "kind",
            "flap",
            "target",
            "direction",
            "hinge",
            "opening",
            "plane",
        ]],
        "petal" => &[&["plane", "kind", "crease", "ends", "petal", "direction"]],
        // An older rabbit ear's `ridge` is stored and not read.
        "rabbit-ear" => &[&[
            "kind",
            "plane",
            "corners",
            "emergent",
            "seed",
            "stayer",
            "direction",
            "ridge",
        ]],
        "swivel" => match via {
            None => &[&[
                "kind",
                "plane",
                "vertex",
                "toward",
                "emergent",
                "seed",
                "stayer",
                "direction",
            ]],
            // With the tools' addition, the points its valley was clicked through.
            Some("valley-mountain") => &[&[
                "plane",
                "kind",
                "via",
                "valley",
                "mountain",
                "swivel",
                "valleyOn",
                "otherEnd",
                "valleyPicks",
            ]],
            Some(_) => &[&[
                "kind",
                "plane",
                "via",
                "pivot",
                "fold",
                "edge",
                "target",
                "seed",
                "direction",
                "ridge",
                "swivel",
            ]],
        },
        _ => return None,
    })
}

/// Refuse an op whose own keys include one this build does not read for its
/// kind (see the module docs). An op of a kind this build does not know is
/// left to serde, which refuses it by its kind.
pub fn check_op_keys(keys: &OpKeys) -> Result<(), BridgeError> {
    let Some(kind) = keys.kind.as_deref() else {
        return Ok(());
    };
    check_keys_as(keys, kind)
}

/// [`check_op_keys`] for an op a call reads as `kind` whatever its own
/// `kind` says (a crimp's or a tuck's own call): a `kind` key is allowed
/// beside the kind's own keys.
pub fn check_keys_as(keys: &OpKeys, kind: &str) -> Result<(), BridgeError> {
    let Some(groups) = known(kind, keys.via.as_deref()) else {
        return Ok(());
    };
    match keys
        .keys
        .iter()
        .find(|key| !groups.iter().any(|group| group.contains(&key.as_str())))
    {
        Some(key) => Err(BridgeError::InvalidInput(format!(
            "op: a {kind} op has no key `{key}` in this build: it may be from a newer build"
        ))),
        None => Ok(()),
    }
}

/// An op read from JSON as the bridge reads one from JavaScript: its keys
/// checked, then the op. For the native tests and tools.
pub fn op_from_json(value: serde_json::Value) -> Result<crate::wire::Op, BridgeError> {
    let keys: OpKeys = serde_json::from_value(value.clone())
        .map_err(|error| BridgeError::InvalidInput(format!("op: {error}")))?;
    check_op_keys(&keys)?;
    serde_json::from_value(value).map_err(|error| BridgeError::InvalidInput(format!("op: {error}")))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn checked(value: serde_json::Value) -> Result<(), String> {
        let keys: OpKeys = serde_json::from_value(value).map_err(|e| e.to_string())?;
        check_op_keys(&keys).map_err(|e| e.to_string())
    }

    /// Every key a valley or mountain reads is let through, the 3D fields
    /// among them; one it does not read is refused, by name.
    #[test]
    fn a_plain_fold_takes_its_own_keys_and_refuses_any_other() {
        let seed = json!({ "scope": "all" });
        let line = json!({ "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] });
        for kind in ["valley", "mountain"] {
            assert_eq!(
                checked(json!({
                    "kind": kind, "line": line, "moving": [0.75, 0.5], "seed": seed,
                    "landing": { "kind": "outer" }, "angle": 90.0, "on": [0.75, 0.5], "up": "front",
                    "side": "positive", "placement": { "placement": "on_top" }, "closure": "include"
                })),
                Ok(())
            );
            let refused = checked(json!({ "kind": kind, "line": line, "seed": seed, "twist": 3 }));
            assert!(
                refused.as_ref().is_err_and(|e| e.contains("`twist`")),
                "{refused:?}"
            );
            // A valley's direction is its kind: it reads no `direction`.
            assert!(
                checked(json!({ "kind": kind, "line": line, "seed": seed, "direction": "valley" }))
                    .is_err()
            );
        }
    }

    /// A key whose value is null or undefined is no key; an op of a kind
    /// this build does not know is left to serde.
    #[test]
    fn a_null_key_is_no_key_and_an_unknown_kind_is_serdes() {
        let seed = json!({ "scope": "all" });
        let line = json!({ "via": "crease", "at": [0.5, 0.5] });
        assert_eq!(
            checked(json!({ "kind": "valley", "line": line, "seed": seed, "twist": null })),
            Ok(())
        );
        assert_eq!(checked(json!({ "kind": "spiral", "twist": 3 })), Ok(()));
    }

    /// Every op the document stores reads, with the keys it stores; a
    /// swivel's form decides its keys.
    #[test]
    fn every_kind_takes_the_documents_keys() {
        let seed = json!({ "scope": "all" });
        let line = json!({ "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] });
        for op in [
            json!({ "kind": "precrease", "line": line, "seed": seed, "direction": "valley", "on": [0.2, 0.2] }),
            json!({ "kind": "precrease", "line": line, "seed": seed, "direction": "valley", "extent": { "kind": "pinch", "at": [0.5, 0.5], "length": 0.1 }, "layers": "chosen" }),
            json!({ "kind": "unfold", "crease": [0.5, 0.5], "direction": "valley", "seed": seed }),
            json!({ "kind": "turn", "axis": "vertical" }),
            json!({ "kind": "rotate", "rotate": { "amount": "quarter", "direction": "cw" } }),
            json!({ "kind": "rotate-3d", "turn": { "frontBack": 10, "leftRight": 0, "spin": -5 } }),
            json!({ "kind": "cp-jump", "cpJson": "{}", "orderJson": "{}", "origin": "cp", "source": { "documentId": "d", "revision": "r" }, "up": "back" }),
            json!({ "kind": "cp-jump", "cpJson": "{}", "orderJson": "{}", "origin": "cp", "turnDeg": 90, "turnedOver": true }),
            json!({ "kind": "cp-jump", "cpJson": "{}", "orderJson": "{}", "origin": "project_cp", "heldAt": [0.25, 0.75], "spatial": true }),
            json!({ "kind": "inside-reverse", "line": line, "seed": seed }),
            json!({ "kind": "rabbit-ear", "corners": [], "emergent": [0.0, 1.0], "seed": seed, "stayer": [0.1, 0.1], "direction": "valley", "ridge": [0.0, 1.0] }),
            json!({ "kind": "swivel", "via": "edge", "edge": [0.5, 0.0], "target": line, "direction": "valley", "fold": [0.5, 0.5] }),
            json!({ "kind": "swivel", "via": "valley-mountain", "valley": {}, "mountain": {}, "otherEnd": {} }),
            json!({ "kind": "swivel", "via": "valley-mountain", "valley": {}, "mountain": {}, "valleyOn": "behind" }),
            json!({ "kind": "swivel", "via": "valley-mountain", "valley": {}, "mountain": {}, "valleyPicks": [[0.25, 0.25]] }),
            json!({ "kind": "collapse", "creases": [], "orderJson": "{}" }),
            json!({ "kind": "collapse", "creases": [], "newCreases": [], "newMarks": [], "orderJson": "{}" }),
            json!({ "kind": "collapse", "creases": [], "heldAt": [0.2, 0.5], "orderJson": "{}" }),
        ] {
            assert_eq!(checked(op.clone()), Ok(()), "{op}");
        }
        assert!(
            checked(
                json!({ "kind": "swivel", "vertex": [0.5, 0.5], "via": "edge-x", "otherEnd": {} })
            )
            .is_err()
        );
        assert!(checked(json!({ "kind": "turn", "axis": "vertical", "angle": 90 })).is_err());
        assert!(
            checked(
                json!({ "kind": "collapse", "creases": [], "newLines": [], "orderJson": "{}" })
            )
            .is_err()
        );
    }
}
