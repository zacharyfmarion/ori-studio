//! A result built by hand for JavaScript, where serde would copy its large
//! lists element by element.

use js_sys::{Object, Reflect};
use serde::Serialize;
use wasm_bindgen::prelude::*;

use crate::{js_error, to_js_value};

/// A plain JS object, built field by field: serde for the small parts, typed
/// arrays copied out of the heap for the large ones.
pub(crate) struct Fields(Object);

impl Fields {
    pub fn new() -> Fields {
        Fields(Object::new())
    }

    /// `value`'s plain object, to add fields to.
    pub fn of(value: &impl Serialize) -> Result<Fields, JsValue> {
        to_js_value(value)?
            .dyn_into::<Object>()
            .map(Fields)
            .map_err(|_| js_error("js_value", "a result is not an object".to_string()))
    }

    pub fn set(self, key: &str, value: impl Into<JsValue>) -> Result<Fields, JsValue> {
        Reflect::set(&self.0, &JsValue::from_str(key), &value.into())?;
        Ok(self)
    }

    pub fn text(self, key: &str, value: &str) -> Result<Fields, JsValue> {
        self.set(key, JsValue::from_str(value))
    }

    /// A count, as JavaScript's number.
    pub fn number(self, key: &str, value: impl Into<f64>) -> Result<Fields, JsValue> {
        self.set(key, JsValue::from_f64(value.into()))
    }

    pub fn plain(self, key: &str, value: &impl Serialize) -> Result<Fields, JsValue> {
        let value = to_js_value(value)?;
        self.set(key, value)
    }
}

impl From<Fields> for JsValue {
    fn from(fields: Fields) -> JsValue {
        fields.0.into()
    }
}
