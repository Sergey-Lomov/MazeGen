use maze_runner::runner::conditions_edit::{self as runner_conditions, ConditionsEditRequest};
use wasm_bindgen::prelude::*;

/// One transactional edit of the conditions config (GitHub issue #1156): add / remove variables,
/// visit effects and passage conditions. Returns the whole new config. On error nothing changes and
/// the error is the JSON of a `ConditionsErrorDto`.
#[wasm_bindgen]
pub fn conditions_edit(request: JsValue) -> Result<JsValue, JsValue> {
    let request: ConditionsEditRequest = serde_wasm_bindgen::from_value(request)
        .map_err(|e| JsValue::from_str(&format!("invalid request: {e}")))?;
    let result = runner_conditions::conditions_edit(&request).map_err(|e| JsValue::from_str(&e))?;
    Ok(serde_wasm_bindgen::to_value(&result).unwrap())
}
