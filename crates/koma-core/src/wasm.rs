use crate::engine::{RuntimeSession, SessionSaveData};
use crate::schema::{StateValue, StoryGraph};
use crate::validator::validate_graph_json_str;
use wasm_bindgen::prelude::*;

fn to_js_err(err: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&err.to_string())
}

#[wasm_bindgen]
pub fn validate_graph_json(graph_json: &str) -> Result<String, JsValue> {
    let report = validate_graph_json_str(graph_json).map_err(to_js_err)?;
    serde_json::to_string(&report).map_err(to_js_err)
}

#[wasm_bindgen]
pub struct WasmStorySession {
    inner: RuntimeSession,
}

#[wasm_bindgen]
impl WasmStorySession {
    #[wasm_bindgen(constructor)]
    pub fn new(graph_json: &str) -> Result<WasmStorySession, JsValue> {
        let graph: StoryGraph = serde_json::from_str(graph_json).map_err(to_js_err)?;
        let inner = RuntimeSession::new(graph).map_err(to_js_err)?;
        Ok(Self { inner })
    }

    pub fn snapshot_json(&self) -> Result<String, JsValue> {
        let snap = self.inner.snapshot().map_err(to_js_err)?;
        serde_json::to_string(&snap).map_err(to_js_err)
    }

    pub fn set_locale(&mut self, locale: Option<String>) -> Result<String, JsValue> {
        let snap = self.inner.set_locale(locale).map_err(to_js_err)?;
        serde_json::to_string(&snap).map_err(to_js_err)
    }

    pub fn advance_next(&mut self) -> Result<String, JsValue> {
        let snap = self.inner.advance_next().map_err(to_js_err)?;
        serde_json::to_string(&snap).map_err(to_js_err)
    }

    pub fn choose(&mut self, edge_id: &str) -> Result<String, JsValue> {
        let snap = self.inner.choose(edge_id).map_err(to_js_err)?;
        serde_json::to_string(&snap).map_err(to_js_err)
    }

    pub fn resolve_puzzle(&mut self, passed: bool) -> Result<String, JsValue> {
        let snap = self.inner.resolve_puzzle(passed).map_err(to_js_err)?;
        serde_json::to_string(&snap).map_err(to_js_err)
    }

    pub fn fire_trigger(&mut self, trigger_id: &str) -> Result<String, JsValue> {
        let res = self.inner.fire_viewport_trigger(trigger_id).map_err(to_js_err)?;
        serde_json::to_string(&res).map_err(to_js_err)
    }

    pub fn step_back(&mut self) -> Result<String, JsValue> {
        let snap = self.inner.step_back().map_err(to_js_err)?;
        serde_json::to_string(&snap).map_err(to_js_err)
    }

    pub fn jump_to_node(&mut self, target_node_id: &str) -> Result<String, JsValue> {
        let snap = self.inner.jump_to_node(target_node_id).map_err(to_js_err)?;
        serde_json::to_string(&snap).map_err(to_js_err)
    }

    pub fn jump_to_node_checked(
        &mut self,
        target_node_id: &str,
        allow_unvisited: bool,
    ) -> Result<String, JsValue> {
        let snap = self
            .inner
            .jump_to_node_checked(target_node_id, allow_unvisited)
            .map_err(to_js_err)?;
        serde_json::to_string(&snap).map_err(to_js_err)
    }

    pub fn branch_map_json(&self) -> Result<String, JsValue> {
        let map = self.inner.branch_map();
        serde_json::to_string(&map).map_err(to_js_err)
    }

    pub fn export_save_json(&self) -> Result<String, JsValue> {
        let save = self.inner.export_save();
        serde_json::to_string(&save).map_err(to_js_err)
    }

    pub fn restore_save_json(&mut self, save_json: &str) -> Result<String, JsValue> {
        let save: SessionSaveData = serde_json::from_str(save_json).map_err(to_js_err)?;
        let snap = self.inner.restore_save(save).map_err(to_js_err)?;
        serde_json::to_string(&snap).map_err(to_js_err)
    }

    pub fn set_variable_json(&mut self, name: &str, val_json: &str) -> Result<String, JsValue> {
        let value: StateValue = serde_json::from_str(val_json).map_err(to_js_err)?;
        let snap = self.inner.set_variable(name, value).map_err(to_js_err)?;
        serde_json::to_string(&snap).map_err(to_js_err)
    }
}
