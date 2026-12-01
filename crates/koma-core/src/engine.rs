use crate::schema::{
    BubblePreset, CharacterDef, CompareOp, Condition, DialogueBoxTheme, Dimensions, EdgeTrigger,
    EditorPosition, GraphLocalePack, GuidedFrameRect, HotspotRect, Layer, LayerContent,
    NodeAchievement, NodeKind, RenderMode, SceneEffect, SceneNode, ScenePuzzle, SceneSprite,
    SpriteKeyframe, StateAction, StateValue, StoryEdge, StoryGraph, TriggerEffect, WeatherParams,
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use thiserror::Error;

const MAX_AUTO_HOPS: usize = 32;
const MAX_HISTORY_STEPS: usize = 100;
const MAX_BACKLOG_ENTRIES: usize = 200;
const MAX_DERIVE_STATES: usize = 512;

#[derive(Debug, Error)]
pub enum EngineError {
    #[error("unsupported story graph schema_version {0}")]
    UnsupportedSchemaVersion(u32),
    #[error("entry node '{0}' was not found in story graph")]
    MissingEntryNode(String),
    #[error("node '{0}' was not found in story graph")]
    MissingNode(String),
    #[error("no available 'Next' transition from node '{0}'")]
    NoNextTransition(String),
    #[error("puzzle on node '{0}' must be solved before advancing")]
    PuzzleRequired(String),
    #[error("node '{0}' is not an active puzzle node")]
    NotAPuzzleNode(String),
    #[error("cannot jump to unvisited node '{0}' without a recorded checkpoint")]
    UnvisitedNodeJump(String),
    #[error("choice edge '{0}' is not valid or its condition is not met from node '{1}'")]
    InvalidChoice(String, String),
    #[error("no puzzle '{0}' transition available from node '{1}'")]
    NoPuzzleTransition(&'static str, String),
    #[error("viewport trigger '{0}' was not found on node '{1}'")]
    MissingTrigger(String, String),
    #[error("cannot step back: history stack is empty")]
    CannotStepBack,
    #[error("undeclared variable '{0}'")]
    UndeclaredVariable(String),
    #[error("type mismatch for variable '{0}': expected {1}, got {2}")]
    VariableTypeMismatch(String, String, String),
    #[error("auto-condition cascade exceeded {0} hops (possible cycle in draft graph)")]
    AutoHopLimitExceeded(usize),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AvailableChoice {
    pub edge_id: String,
    pub to: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hotspot: Option<HotspotRect>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ViewportTriggerStatus {
    pub id: String,
    pub scroll_progress: f32,
    pub once: bool,
    pub already_fired: bool,
    pub condition_met: bool,
    pub effect: TriggerEffect,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct NodeCheckpoint {
    pub state: BTreeMap<String, StateValue>,
    #[serde(default)]
    pub fired_triggers: BTreeSet<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DialogueLogEntry {
    pub step: usize,
    pub node_id: String,
    pub node_title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speaker: Option<String>,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub choice_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BranchMapNode {
    pub id: String,
    pub title: String,
    pub kind: NodeKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    pub editor_pos: EditorPosition,
    pub is_visited: bool,
    pub is_current: bool,
    pub has_checkpoint: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BranchMapEdge {
    pub id: String,
    pub from: String,
    pub to: String,
    pub is_choice: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub is_unlocked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BranchMapSnapshot {
    pub nodes: Vec<BranchMapNode>,
    pub edges: Vec<BranchMapEdge>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SessionSaveData {
    pub current_node_id: String,
    pub state: BTreeMap<String, StateValue>,
    pub visited_nodes: Vec<String>,
    #[serde(default)]
    pub traversed_edges: BTreeSet<String>,
    #[serde(default)]
    pub fired_triggers: BTreeSet<String>,
    #[serde(default)]
    pub checkpoints: BTreeMap<String, NodeCheckpoint>,
    #[serde(default)]
    pub backlog: Vec<DialogueLogEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeSnapshot {
    pub current_node_id: String,
    pub title: String,
    pub kind: NodeKind,
    pub effective_render_mode: RenderMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scene_effect: Option<SceneEffect>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub achievement: Option<NodeAchievement>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub puzzle: Option<ScenePuzzle>,
    #[serde(default)]
    pub has_puzzle_failure_edge: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sprites: Vec<SceneSprite>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub camera_keyframes: Vec<SpriteKeyframe>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub characters: Vec<CharacterDef>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dialogue_theme: Option<DialogueBoxTheme>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bubble_presets: Vec<BubblePreset>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub guided_frames: Vec<GuidedFrameRect>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weather_effect: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weather_params: Option<WeatherParams>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_advance_ms: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub typing_speed_cps: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub voice_blip_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bg_fit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_aspect: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strip_bg_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spacer_height_px: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spacer_bg_end: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub animated_loop_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub afterword_title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub afterword_text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub afterword_image_url: Option<String>,
    #[serde(default)]
    pub protect_artwork: bool,
    #[serde(default)]
    pub progressive_reveal: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comic_submode: Option<String>,
    #[serde(default)]
    pub cover_spread_offset: bool,
    #[serde(default)]
    pub screentone_crisp: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dimensions: Option<Dimensions>,
    pub visible_layers: Vec<Layer>,
    pub viewport_triggers: Vec<ViewportTriggerStatus>,
    pub available_choices: Vec<AvailableChoice>,
    pub can_advance_next: bool,
    pub can_step_back: bool,
    pub is_ending: bool,
    pub state: BTreeMap<String, StateValue>,
    pub visited_nodes: Vec<String>,
    pub backlog: Vec<DialogueLogEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TriggerFiredResult {
    pub fired: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effect: Option<TriggerEffect>,
    pub snapshot: RuntimeSnapshot,
}

#[derive(Debug, Clone)]
struct HistoryEntry {
    current_node_id: String,
    state: BTreeMap<String, StateValue>,
    visited_nodes: Vec<String>,
    traversed_edges: BTreeSet<String>,
    fired_triggers: BTreeSet<String>,
    checkpoints: BTreeMap<String, NodeCheckpoint>,
    backlog: Vec<DialogueLogEntry>,
}

#[derive(Debug, Clone)]
pub struct RuntimeSession {
    graph: StoryGraph,
    locale: Option<String>,
    current_node_id: String,
    state: BTreeMap<String, StateValue>,
    visited_nodes: Vec<String>,
    traversed_edges: BTreeSet<String>,
    fired_triggers: BTreeSet<String>,
    checkpoints: BTreeMap<String, NodeCheckpoint>,
    backlog: Vec<DialogueLogEntry>,
    history: Vec<HistoryEntry>,
}

impl RuntimeSession {
    pub fn new(graph: StoryGraph) -> Result<Self, EngineError> {
        if graph.schema_version == 0 || graph.schema_version > 1 {
            return Err(EngineError::UnsupportedSchemaVersion(graph.schema_version));
        }
        let state = initial_variables(&graph);

        let entry_id = graph.entry_node_id.clone();
        let mut session = Self {
            graph,
            locale: None,
            current_node_id: entry_id.clone(),
            state,
            visited_nodes: Vec::new(),
            traversed_edges: BTreeSet::new(),
            fired_triggers: BTreeSet::new(),
            checkpoints: BTreeMap::new(),
            backlog: Vec::new(),
            history: Vec::new(),
        };

        if session.find_node(&entry_id).is_none() {
            return Err(EngineError::MissingEntryNode(entry_id));
        }

        session.enter_node(&entry_id, None)?;
        session.run_auto_hops()?;
        Ok(session)
    }

    pub fn set_locale(&mut self, locale: Option<String>) -> Result<RuntimeSnapshot, EngineError> {
        self.locale = locale.filter(|s| !s.trim().is_empty());
        self.snapshot()
    }

    pub fn export_save(&self) -> SessionSaveData {
        SessionSaveData {
            current_node_id: self.current_node_id.clone(),
            state: self.state.clone(),
            visited_nodes: self.visited_nodes.clone(),
            traversed_edges: self.traversed_edges.clone(),
            fired_triggers: self.fired_triggers.clone(),
            checkpoints: self.checkpoints.clone(),
            backlog: self.backlog.clone(),
        }
    }

    pub fn restore_save(&mut self, save: SessionSaveData) -> Result<RuntimeSnapshot, EngineError> {
        if self.find_node(&save.current_node_id).is_none() {
            return Err(EngineError::MissingNode(save.current_node_id));
        }
        self.history.clear();

        let merged_state = merge_state(&self.graph, save.state);
        let mut checkpoints = save.checkpoints;
        checkpoints.retain(|id, _| self.find_node(id).is_some());
        for cp in checkpoints.values_mut() {
            cp.state = merge_state(&self.graph, std::mem::take(&mut cp.state));
        }

        let valid_edge_ids: BTreeSet<&str> =
            self.graph.edges.iter().map(|e| e.id.as_str()).collect();
        let mut traversed = save.traversed_edges;
        traversed.retain(|eid| valid_edge_ids.contains(eid.as_str()));

        let mut backlog = save.backlog;
        if backlog.len() > MAX_BACKLOG_ENTRIES {
            let excess = backlog.len() - MAX_BACKLOG_ENTRIES;
            backlog.drain(0..excess);
        }

        self.current_node_id = save.current_node_id.clone();
        self.state = merged_state;
        self.visited_nodes = if save.visited_nodes.is_empty() {
            vec![self.current_node_id.clone()]
        } else {
            save.visited_nodes
        };
        self.traversed_edges = traversed;
        self.fired_triggers = save.fired_triggers;
        self.checkpoints = checkpoints;
        self.backlog = backlog;

        self.record_checkpoint(&self.current_node_id.clone());
        self.snapshot()
    }

    fn transact(
        &mut self,
        step: impl FnOnce(&mut Self) -> Result<(), EngineError>,
    ) -> Result<RuntimeSnapshot, EngineError> {
        self.push_history();
        if let Err(err) = step(&mut *self).and_then(|_| self.run_auto_hops()) {
            let _ = self.step_back();
            return Err(err);
        }
        self.snapshot()
    }

    /// Seam #1 safe Branch Map jump:
    /// Restores exact accumulated story variables from recorded `NodeCheckpoint` if available,
    /// or deterministically reconstructs path state via BFS simulation from `entry_node_id` when `allow_unvisited` is true.
    pub fn jump_to_node(&mut self, target_node_id: &str) -> Result<RuntimeSnapshot, EngineError> {
        self.jump_to_node_checked(target_node_id, true)
    }

    pub fn jump_to_node_checked(
        &mut self,
        target_node_id: &str,
        allow_unvisited: bool,
    ) -> Result<RuntimeSnapshot, EngineError> {
        if self.find_node(target_node_id).is_none() {
            return Err(EngineError::MissingNode(target_node_id.to_string()));
        }
        if !allow_unvisited
            && !self.checkpoints.contains_key(target_node_id)
            && target_node_id != self.graph.entry_node_id
        {
            return Err(EngineError::UnvisitedNodeJump(target_node_id.to_string()));
        }

        let target_owned = target_node_id.to_string();
        self.transact(|s| {
            let resolved_cp = if let Some(existing) = s.checkpoints.get(&target_owned) {
                existing.clone()
            } else {
                derive_checkpoint_for_node(&s.graph, &target_owned)
            };

            s.current_node_id = target_owned.clone();
            s.state = resolved_cp.state.clone();
            s.fired_triggers = resolved_cp.fired_triggers.clone();
            if s.visited_nodes.last().map(|x| x.as_str()) != Some(target_owned.as_str()) {
                s.visited_nodes.push(target_owned.clone());
            }
            s.checkpoints.insert(target_owned.clone(), resolved_cp);
            s.append_node_dialogues_to_backlog(
                &target_owned,
                Some("__koma_map_jump__".to_string()),
            );
            Ok(())
        })
    }

    pub fn branch_map(&self) -> BranchMapSnapshot {
        let visited_set: BTreeSet<&str> = self.visited_nodes.iter().map(|s| s.as_str()).collect();
        let pack = self.active_locale_pack();

        let nodes = self
            .graph
            .nodes
            .iter()
            .map(|n| {
                let is_visited = visited_set.contains(n.id.as_str())
                    || self.checkpoints.contains_key(&n.id);
                let title = pack
                    .and_then(|p| p.node_titles.get(&n.id))
                    .cloned()
                    .unwrap_or_else(|| n.title.clone());
                BranchMapNode {
                    id: n.id.clone(),
                    title,
                    kind: n.kind,
                    group: n.group.clone(),
                    editor_pos: n.editor_pos,
                    is_visited,
                    is_current: n.id == self.current_node_id,
                    has_checkpoint: self.checkpoints.contains_key(&n.id),
                }
            })
            .collect();

        let edges = self
            .graph
            .edges
            .iter()
            .map(|e| {
                let is_choice = matches!(
                    e.trigger,
                    EdgeTrigger::Choice { .. }
                        | EdgeTrigger::PuzzleSuccess
                        | EdgeTrigger::PuzzleFailure
                );
                let label = match &e.trigger {
                    EdgeTrigger::Choice { label, .. } => Some(
                        pack.and_then(|p| p.choices.get(&e.id).map(|c| c.label.clone()))
                            .unwrap_or_else(|| label.clone()),
                    ),
                    EdgeTrigger::PuzzleSuccess => Some("__koma_puzzle_ok__".to_string()),
                    EdgeTrigger::PuzzleFailure => Some("__koma_puzzle_fail__".to_string()),
                    _ => None,
                };
                let is_unlocked = self.traversed_edges.contains(&e.id);
                BranchMapEdge {
                    id: e.id.clone(),
                    from: e.from.clone(),
                    to: e.to.clone(),
                    is_choice,
                    label,
                    is_unlocked,
                }
            })
            .collect();

        BranchMapSnapshot { nodes, edges }
    }

    pub fn snapshot(&self) -> Result<RuntimeSnapshot, EngineError> {
        let node = self
            .find_node(&self.current_node_id)
            .ok_or_else(|| EngineError::MissingNode(self.current_node_id.clone()))?;
        let pack = self.active_locale_pack();

        let mut visible_layers: Vec<Layer> = node
            .layers
            .iter()
            .filter(|layer| match &layer.visible_if {
                Some(cond) => eval_condition(cond, &self.state),
                None => true,
            })
            .map(|layer| localize_layer(layer, pack))
            .collect();
        visible_layers.sort_by_key(|l| l.z_index);

        let viewport_triggers = node
            .viewport_triggers
            .iter()
            .map(|vt| {
                let key = trigger_key(&self.current_node_id, &vt.id);
                let already_fired = self.fired_triggers.contains(&key);
                let condition_met = match &vt.condition {
                    Some(cond) => eval_condition(cond, &self.state),
                    None => true,
                };
                ViewportTriggerStatus {
                    id: vt.id.clone(),
                    scroll_progress: vt.scroll_progress,
                    once: vt.once,
                    already_fired,
                    condition_met,
                    effect: vt.effect.clone(),
                }
            })
            .collect();

        let outgoing = self.sorted_outgoing(&self.current_node_id);
        let mut available_choices = Vec::new();
        let mut can_advance_next = false;
        let mut has_puzzle_failure_edge = false;
        let is_active_puzzle = node.kind == NodeKind::Puzzle && node.puzzle.is_some();

        for edge in outgoing {
            let cond_ok = edge
                .condition
                .as_ref()
                .map(|c| eval_condition(c, &self.state))
                .unwrap_or(true);
            if !cond_ok {
                continue;
            }
            match &edge.trigger {
                EdgeTrigger::Choice { label, hint } => {
                    let loc_choice = pack.and_then(|p| p.choices.get(&edge.id));
                    available_choices.push(AvailableChoice {
                        edge_id: edge.id.clone(),
                        to: edge.to.clone(),
                        label: loc_choice
                            .map(|c| c.label.clone())
                            .unwrap_or_else(|| label.clone()),
                        hint: loc_choice
                            .and_then(|c| c.hint.clone())
                            .or_else(|| hint.clone()),
                        hotspot: edge.hotspot.clone(),
                    });
                }
                EdgeTrigger::Next => {
                    if !is_active_puzzle {
                        can_advance_next = true;
                    }
                }
                EdgeTrigger::PuzzleFailure => {
                    has_puzzle_failure_edge = true;
                }
                EdgeTrigger::PuzzleSuccess | EdgeTrigger::AutoCondition => {}
            }
        }

        let localized_title = pack
            .and_then(|p| p.node_titles.get(&node.id))
            .cloned()
            .unwrap_or_else(|| node.title.clone());

        let localized_puzzle = node.puzzle.as_ref().map(|puz| {
            let mut copy = puz.clone();
            if let Some(lp) = pack.and_then(|p| p.puzzles.get(&node.id)) {
                if let Some(ref pr) = lp.prompt {
                    copy.prompt = pr.clone();
                }
                if lp.hint.is_some() {
                    copy.hint = lp.hint.clone();
                }
                if !lp.options.is_empty() {
                    copy.options = lp.options.clone();
                }
            }
            copy
        });

        Ok(RuntimeSnapshot {
            current_node_id: node.id.clone(),
            title: localized_title,
            kind: node.kind,
            effective_render_mode: node.render_mode_override.unwrap_or(self.graph.render_mode),
            scene_effect: node.scene_effect,
            achievement: node.achievement.clone(),
            puzzle: localized_puzzle,
            has_puzzle_failure_edge,
            sprites: node.sprites.clone(),
            camera_keyframes: node.camera_keyframes.clone(),
            characters: self.graph.characters.clone(),
            dialogue_theme: self.graph.dialogue_theme.clone(),
            bubble_presets: self.graph.bubble_presets.clone(),
            guided_frames: node.guided_frames.clone(),
            weather_effect: node.weather_effect.clone(),
            weather_params: node.weather_params.clone(),
            auto_advance_ms: node.auto_advance_ms,
            typing_speed_cps: node.typing_speed_cps,
            voice_blip_url: node.voice_blip_url.clone(),
            bg_fit: node.bg_fit.clone(),
            stage_aspect: self.graph.stage_aspect.clone(),
            strip_bg_color: node.strip_bg_color.clone(),
            spacer_height_px: node.spacer_height_px,
            spacer_bg_end: node.spacer_bg_end.clone(),
            animated_loop_url: node.animated_loop_url.clone(),
            afterword_title: self.graph.afterword_title.clone(),
            afterword_text: self.graph.afterword_text.clone(),
            afterword_image_url: self.graph.afterword_image_url.clone(),
            protect_artwork: self.graph.protect_artwork,
            progressive_reveal: node.progressive_reveal,
            comic_submode: self.graph.comic_submode.clone(),
            cover_spread_offset: self.graph.cover_spread_offset,
            screentone_crisp: self.graph.screentone_crisp,
            dimensions: node.dimensions,
            visible_layers,
            viewport_triggers,
            available_choices,
            can_advance_next,
            can_step_back: !self.history.is_empty(),
            is_ending: node.kind == NodeKind::Ending,
            state: self.state.clone(),
            visited_nodes: self.visited_nodes.clone(),
            backlog: self.backlog.clone(),
        })
    }

    pub fn advance_next(&mut self) -> Result<RuntimeSnapshot, EngineError> {
        let curr_node = self
            .find_node(&self.current_node_id)
            .ok_or_else(|| EngineError::MissingNode(self.current_node_id.clone()))?;
        if curr_node.kind == NodeKind::Puzzle && curr_node.puzzle.is_some() {
            return Err(EngineError::PuzzleRequired(self.current_node_id.clone()));
        }

        let next_edge = self
            .sorted_outgoing(&self.current_node_id)
            .into_iter()
            .find(|e| {
                matches!(e.trigger, EdgeTrigger::Next)
                    && e.condition
                        .as_ref()
                        .map(|c| eval_condition(c, &self.state))
                        .unwrap_or(true)
            })
            .cloned()
            .ok_or_else(|| EngineError::NoNextTransition(self.current_node_id.clone()))?;

        self.transact(|s| s.execute_transition(&next_edge, None))
    }

    pub fn choose(&mut self, edge_id: &str) -> Result<RuntimeSnapshot, EngineError> {
        let choice_edge = self
            .graph
            .edges
            .iter()
            .find(|e| {
                e.id == edge_id
                    && e.from == self.current_node_id
                    && matches!(e.trigger, EdgeTrigger::Choice { .. })
                    && e.condition
                        .as_ref()
                        .map(|c| eval_condition(c, &self.state))
                        .unwrap_or(true)
            })
            .cloned()
            .ok_or_else(|| {
                EngineError::InvalidChoice(edge_id.to_string(), self.current_node_id.clone())
            })?;

        let chosen_label = match &choice_edge.trigger {
            EdgeTrigger::Choice { label, .. } => Some(
                self.active_locale_pack()
                    .and_then(|p| p.choices.get(&choice_edge.id).map(|c| c.label.clone()))
                    .unwrap_or_else(|| label.clone()),
            ),
            _ => None,
        };

        self.transact(|s| s.execute_transition(&choice_edge, chosen_label))
    }

    pub fn resolve_puzzle(&mut self, passed: bool) -> Result<RuntimeSnapshot, EngineError> {
        let node = self
            .find_node(&self.current_node_id)
            .ok_or_else(|| EngineError::MissingNode(self.current_node_id.clone()))?
            .clone();

        if node.kind != NodeKind::Puzzle || node.puzzle.is_none() {
            return Err(EngineError::NotAPuzzleNode(self.current_node_id.clone()));
        }

        // Check outgoing transition BEFORE mutating history/state
        let outgoing = self.sorted_outgoing(&self.current_node_id);
        let target_edge = if passed {
            outgoing
                .iter()
                .find(|e| {
                    matches!(e.trigger, EdgeTrigger::PuzzleSuccess)
                        && e.condition
                            .as_ref()
                            .map(|c| eval_condition(c, &self.state))
                            .unwrap_or(true)
                })
                .or_else(|| {
                    outgoing.iter().find(|e| {
                        matches!(e.trigger, EdgeTrigger::Next)
                            && e.condition
                                .as_ref()
                                .map(|c| eval_condition(c, &self.state))
                                .unwrap_or(true)
                    })
                })
                .copied()
                .cloned()
                .ok_or_else(|| {
                    EngineError::NoPuzzleTransition("success", self.current_node_id.clone())
                })?
        } else {
            outgoing
                .into_iter()
                .find(|e| {
                    matches!(e.trigger, EdgeTrigger::PuzzleFailure)
                        && e.condition
                            .as_ref()
                            .map(|c| eval_condition(c, &self.state))
                            .unwrap_or(true)
                })
                .cloned()
                .ok_or_else(|| {
                    EngineError::NoPuzzleTransition("failure", self.current_node_id.clone())
                })?
        };

        let log_label = if passed {
            "__koma_puzzle_ok__".to_string()
        } else {
            "__koma_puzzle_fail__".to_string()
        };

        self.transact(|s| {
            if passed {
                if let Some(ref puz) = node.puzzle {
                    if let Some(ref var_name) = puz.reward_var {
                        if let Some(StateValue::Bool(slot)) = s.state.get_mut(var_name) {
                            *slot = true;
                        }
                    }
                }
            }
            s.execute_transition(&target_edge, Some(log_label))
        })
    }

    pub fn fire_viewport_trigger(
        &mut self,
        trigger_id: &str,
    ) -> Result<TriggerFiredResult, EngineError> {
        let node = self
            .find_node(&self.current_node_id)
            .ok_or_else(|| EngineError::MissingNode(self.current_node_id.clone()))?
            .clone();

        let trigger = node
            .viewport_triggers
            .iter()
            .find(|vt| vt.id == trigger_id)
            .ok_or_else(|| {
                EngineError::MissingTrigger(
                    trigger_id.to_string(),
                    self.current_node_id.clone(),
                )
            })?;

        let key = trigger_key(&self.current_node_id, trigger_id);
        if trigger.once && self.fired_triggers.contains(&key) {
            return Ok(TriggerFiredResult {
                fired: false,
                effect: None,
                snapshot: self.snapshot()?,
            });
        }

        let cond_ok = trigger
            .condition
            .as_ref()
            .map(|c| eval_condition(c, &self.state))
            .unwrap_or(true);

        if !cond_ok {
            return Ok(TriggerFiredResult {
                fired: false,
                effect: None,
                snapshot: self.snapshot()?,
            });
        }

        self.fired_triggers.insert(key);
        if let TriggerEffect::MutateState { actions } = &trigger.effect {
            apply_actions(actions, &mut self.state);
        }
        self.record_checkpoint(&self.current_node_id.clone());

        Ok(TriggerFiredResult {
            fired: true,
            effect: Some(trigger.effect.clone()),
            snapshot: self.snapshot()?,
        })
    }

    pub fn step_back(&mut self) -> Result<RuntimeSnapshot, EngineError> {
        let prev = self.history.pop().ok_or(EngineError::CannotStepBack)?;
        self.current_node_id = prev.current_node_id;
        self.state = prev.state;
        self.visited_nodes = prev.visited_nodes;
        self.traversed_edges = prev.traversed_edges;
        self.fired_triggers = prev.fired_triggers;
        self.checkpoints = prev.checkpoints;
        self.backlog = prev.backlog;
        self.snapshot()
    }

    pub fn set_variable(
        &mut self,
        name: &str,
        value: StateValue,
    ) -> Result<RuntimeSnapshot, EngineError> {
        let def = self
            .graph
            .variables
            .get(name)
            .ok_or_else(|| EngineError::UndeclaredVariable(name.to_string()))?;

        if def.initial.value_type() != value.value_type() {
            return Err(EngineError::VariableTypeMismatch(
                name.to_string(),
                def.initial.type_name().to_string(),
                value.type_name().to_string(),
            ));
        }

        self.state.insert(name.to_string(), value);
        self.record_checkpoint(&self.current_node_id.clone());
        self.snapshot()
    }

    fn active_locale_pack(&self) -> Option<&GraphLocalePack> {
        self.locale
            .as_ref()
            .and_then(|loc| self.graph.locales.get(loc))
    }

    fn find_node(&self, id: &str) -> Option<&SceneNode> {
        self.graph.nodes.iter().find(|n| n.id == id)
    }

    fn sorted_outgoing(&self, node_id: &str) -> Vec<&StoryEdge> {
        sorted_outgoing_in_graph(&self.graph, node_id)
    }

    fn push_history(&mut self) {
        if self.history.len() >= MAX_HISTORY_STEPS {
            self.history.remove(0);
        }
        self.history.push(HistoryEntry {
            current_node_id: self.current_node_id.clone(),
            state: self.state.clone(),
            visited_nodes: self.visited_nodes.clone(),
            traversed_edges: self.traversed_edges.clone(),
            fired_triggers: self.fired_triggers.clone(),
            checkpoints: self.checkpoints.clone(),
            backlog: self.backlog.clone(),
        });
    }

    fn record_checkpoint(&mut self, node_id: &str) {
        self.checkpoints.insert(
            node_id.to_string(),
            NodeCheckpoint {
                state: self.state.clone(),
                fired_triggers: self.fired_triggers.clone(),
            },
        );
    }

    fn execute_transition(
        &mut self,
        edge: &StoryEdge,
        choice_label: Option<String>,
    ) -> Result<(), EngineError> {
        self.traversed_edges.insert(edge.id.clone());
        apply_actions(&edge.actions, &mut self.state);
        self.enter_node(&edge.to, choice_label)
    }

    fn enter_node(
        &mut self,
        node_id: &str,
        choice_label: Option<String>,
    ) -> Result<(), EngineError> {
        let node = self
            .find_node(node_id)
            .ok_or_else(|| EngineError::MissingNode(node_id.to_string()))?
            .clone();
        self.current_node_id = node.id.clone();
        self.visited_nodes.push(self.current_node_id.clone());
        apply_actions(&node.on_enter_actions, &mut self.state);
        self.record_checkpoint(&node.id);
        self.append_node_dialogues_to_backlog(&node.id, choice_label);
        Ok(())
    }

    fn append_node_dialogues_to_backlog(&mut self, node_id: &str, mut choice_label: Option<String>) {
        let Some(node) = self.find_node(node_id).cloned() else {
            return;
        };
        let pack = self.active_locale_pack().cloned();
        let node_title = pack
            .as_ref()
            .and_then(|p| p.node_titles.get(&node.id))
            .cloned()
            .unwrap_or_else(|| node.title.clone());

        let mut added_any = false;
        for layer in &node.layers {
            if let Some(cond) = &layer.visible_if {
                if !eval_condition(cond, &self.state) {
                    continue;
                }
            }
            if let LayerContent::Dialogue { speaker, text, .. } = &layer.content {
                let loc = pack.as_ref().and_then(|p| p.dialogues.get(&layer.id));
                let step = self.backlog.last().map(|e| e.step + 1).unwrap_or(1);
                self.backlog.push(DialogueLogEntry {
                    step,
                    node_id: node.id.clone(),
                    node_title: node_title.clone(),
                    speaker: loc
                        .and_then(|d| d.speaker.clone())
                        .or_else(|| speaker.clone()),
                    text: loc
                        .map(|d| d.text.clone())
                        .unwrap_or_else(|| text.clone()),
                    choice_label: choice_label.take(),
                });
                added_any = true;
            }
        }

        if !added_any {
            if let Some(ch) = choice_label {
                let step = self.backlog.last().map(|e| e.step + 1).unwrap_or(1);
                self.backlog.push(DialogueLogEntry {
                    step,
                    node_id: node.id,
                    node_title,
                    speaker: None,
                    text: "—".to_string(),
                    choice_label: Some(ch),
                });
            }
        }

        if self.backlog.len() > MAX_BACKLOG_ENTRIES {
            let excess = self.backlog.len() - MAX_BACKLOG_ENTRIES;
            self.backlog.drain(0..excess);
        }
    }

    fn run_auto_hops(&mut self) -> Result<(), EngineError> {
        for hop in 0..=MAX_AUTO_HOPS {
            let auto_edge = self
                .sorted_outgoing(&self.current_node_id)
                .into_iter()
                .find(|e| {
                    matches!(e.trigger, EdgeTrigger::AutoCondition)
                        && e.condition
                            .as_ref()
                            .map(|c| eval_condition(c, &self.state))
                            .unwrap_or(true)
                })
                .cloned();

            match auto_edge {
                Some(edge) => {
                    if hop == MAX_AUTO_HOPS {
                        return Err(EngineError::AutoHopLimitExceeded(MAX_AUTO_HOPS));
                    }
                    self.execute_transition(&edge, None)?;
                }
                None => return Ok(()),
            }
        }
        Ok(())
    }
}

fn merge_state(
    graph: &StoryGraph,
    saved: BTreeMap<String, StateValue>,
) -> BTreeMap<String, StateValue> {
    let mut merged = initial_variables(graph);
    for (k, v) in saved {
        if let Some(slot) = merged.get_mut(&k) {
            if slot.value_type() == v.value_type() {
                *slot = v;
            }
        }
    }
    merged
}

fn initial_variables(graph: &StoryGraph) -> BTreeMap<String, StateValue> {
    graph
        .variables
        .iter()
        .map(|(k, def)| (k.clone(), def.initial.clone()))
        .collect()
}

fn sorted_outgoing_in_graph<'a>(graph: &'a StoryGraph, node_id: &str) -> Vec<&'a StoryEdge> {
    let mut edges: Vec<(usize, &StoryEdge)> = graph
        .edges
        .iter()
        .enumerate()
        .filter(|(_, e)| e.from == node_id)
        .collect();
    edges.sort_by(|(ia, a), (ib, b)| b.priority.cmp(&a.priority).then_with(|| ia.cmp(ib)));
    edges.into_iter().map(|(_, e)| e).collect()
}

fn localize_layer(layer: &Layer, pack: Option<&GraphLocalePack>) -> Layer {
    let Some(pack) = pack else {
        return layer.clone();
    };
    let Some(loc) = pack.dialogues.get(&layer.id) else {
        return layer.clone();
    };
    let mut copy = layer.clone();
    if let LayerContent::Dialogue { speaker, text, .. } = &mut copy.content {
        if loc.speaker.is_some() {
            *speaker = loc.speaker.clone();
        }
        *text = loc.text.clone();
    }
    copy
}

/// Deterministically derives story state & fired triggers along a valid path from `entry_node_id`
/// to `target_node_id` when no runtime checkpoint was previously recorded.
fn derive_checkpoint_for_node(graph: &StoryGraph, target_node_id: &str) -> NodeCheckpoint {
    let base_state = initial_variables(graph);
    let Some(entry) = graph.nodes.iter().find(|n| n.id == graph.entry_node_id) else {
        return NodeCheckpoint {
            state: base_state,
            fired_triggers: BTreeSet::new(),
        };
    };

    // Pass 1: Condition-respecting BFS (simulating on_enter_actions, viewport MutateState triggers, and edge actions)
    if let Some(cp) = bfs_simulate_to_target(graph, entry, target_node_id, true) {
        return cp;
    }

    // Pass 2: Structural fallback ignoring unmet conditions (e.g. draft author preview jump)
    if let Some(cp) = bfs_simulate_to_target(graph, entry, target_node_id, false) {
        return cp;
    }

    let mut fallback = base_state;
    if let Some(target) = graph.nodes.iter().find(|n| n.id == target_node_id) {
        apply_actions(&target.on_enter_actions, &mut fallback);
    }
    NodeCheckpoint {
        state: fallback,
        fired_triggers: BTreeSet::new(),
    }
}

fn bfs_simulate_to_target(
    graph: &StoryGraph,
    entry: &SceneNode,
    target_node_id: &str,
    respect_conditions: bool,
) -> Option<NodeCheckpoint> {
    let mut start_state = initial_variables(graph);
    apply_actions(&entry.on_enter_actions, &mut start_state);

    let mut queue: VecDeque<(String, BTreeMap<String, StateValue>, BTreeSet<String>, usize)> =
        VecDeque::new();
    let mut visited_states: BTreeSet<(String, String)> = BTreeSet::new();

    queue.push_back((entry.id.clone(), start_state, BTreeSet::new(), 0));

    while let Some((curr_id, curr_state, curr_triggers, depth)) = queue.pop_front() {
        if curr_id == target_node_id {
            return Some(NodeCheckpoint {
                state: curr_state,
                fired_triggers: curr_triggers,
            });
        }
        if depth > graph.nodes.len() * 2 + 8 {
            continue;
        }

        let state_sig = serde_json::to_string(&curr_state).unwrap_or_default();
        if !visited_states.insert((curr_id.clone(), state_sig)) {
            continue;
        }
        if visited_states.len() >= MAX_DERIVE_STATES {
            break;
        }

        // Consider both current state and state after firing eligible MutateState viewport triggers on curr_id
        let mut candidate_states = vec![(curr_state.clone(), curr_triggers.clone())];
        if let Some(curr_node) = graph.nodes.iter().find(|n| n.id == curr_id) {
            let mut post_trig_state = curr_state;
            let mut post_triggers = curr_triggers;
            let mut mutated = false;
            for vt in &curr_node.viewport_triggers {
                let key = trigger_key(&curr_id, &vt.id);
                if vt.once && post_triggers.contains(&key) {
                    continue;
                }
                let cond_ok = !respect_conditions
                    || vt
                        .condition
                        .as_ref()
                        .map(|c| eval_condition(c, &post_trig_state))
                        .unwrap_or(true);
                if cond_ok {
                    if let TriggerEffect::MutateState { actions } = &vt.effect {
                        apply_actions(actions, &mut post_trig_state);
                        post_triggers.insert(key);
                        mutated = true;
                    }
                }
            }
            if mutated {
                candidate_states.push((post_trig_state, post_triggers));
            }
        }

        for (st, trigs) in candidate_states {
            for edge in sorted_outgoing_in_graph(graph, &curr_id) {
                if respect_conditions {
                    if let Some(cond) = &edge.condition {
                        if !eval_condition(cond, &st) {
                            continue;
                        }
                    }
                }
                let Some(next_node) = graph.nodes.iter().find(|n| n.id == edge.to) else {
                    continue;
                };
                let mut next_state = st.clone();
                if matches!(edge.trigger, EdgeTrigger::PuzzleSuccess) {
                    if let Some(curr_node) = graph.nodes.iter().find(|n| n.id == curr_id) {
                        if let Some(ref puz) = curr_node.puzzle {
                            if let Some(ref var_name) = puz.reward_var {
                                if let Some(StateValue::Bool(slot)) = next_state.get_mut(var_name) {
                                    *slot = true;
                                }
                            }
                        }
                    }
                }
                apply_actions(&edge.actions, &mut next_state);
                apply_actions(&next_node.on_enter_actions, &mut next_state);
                queue.push_back((
                    next_node.id.clone(),
                    next_state,
                    trigs.clone(),
                    depth + 1,
                ));
            }
        }
    }

    None
}

fn trigger_key(node_id: &str, trigger_id: &str) -> String {
    format!("{node_id}::{trigger_id}")
}

pub fn eval_condition(cond: &Condition, state: &BTreeMap<String, StateValue>) -> bool {
    match cond {
        Condition::Compare { var, op, value } => {
            let Some(current) = state.get(var.as_str()) else {
                return false;
            };
            match (current, value, op) {
                (StateValue::Bool(a), StateValue::Bool(b), CompareOp::Eq) => a == b,
                (StateValue::Bool(a), StateValue::Bool(b), CompareOp::Neq) => a != b,
                (StateValue::Text(a), StateValue::Text(b), CompareOp::Eq) => a == b,
                (StateValue::Text(a), StateValue::Text(b), CompareOp::Neq) => a != b,
                (StateValue::Int(a), StateValue::Int(b), CompareOp::Eq) => a == b,
                (StateValue::Int(a), StateValue::Int(b), CompareOp::Neq) => a != b,
                (StateValue::Int(a), StateValue::Int(b), CompareOp::Gt) => a > b,
                (StateValue::Int(a), StateValue::Int(b), CompareOp::Gte) => a >= b,
                (StateValue::Int(a), StateValue::Int(b), CompareOp::Lt) => a < b,
                (StateValue::Int(a), StateValue::Int(b), CompareOp::Lte) => a <= b,
                _ => false,
            }
        }
        Condition::And { conditions } => conditions.iter().all(|c| eval_condition(c, state)),
        Condition::Or { conditions } => conditions.iter().any(|c| eval_condition(c, state)),
        Condition::Not { condition } => !eval_condition(condition, state),
    }
}

fn apply_actions(actions: &[StateAction], state: &mut BTreeMap<String, StateValue>) {
    for action in actions {
        match action {
            StateAction::Set { var, value } => {
                if let Some(slot) = state.get_mut(var.as_str()) {
                    if slot.value_type() == value.value_type() {
                        *slot = value.clone();
                    }
                }
            }
            StateAction::Add { var, delta } => {
                if let Some(StateValue::Int(v)) = state.get_mut(var.as_str()) {
                    *v = v.saturating_add(*delta);
                }
            }
            StateAction::Sub { var, delta } => {
                if let Some(StateValue::Int(v)) = state.get_mut(var.as_str()) {
                    *v = v.saturating_sub(*delta);
                }
            }
            StateAction::Toggle { var } => {
                if let Some(StateValue::Bool(v)) = state.get_mut(var.as_str()) {
                    *v = !*v;
                }
            }
        }
    }
}
