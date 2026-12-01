use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

fn default_schema_version() -> u32 {
    1
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum RenderMode {
    MangaPagedRtl,
    ComicPagedLtr,
    ManhwaScroll,
    VisualNovel,
    #[default]
    HybridComic,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum NodeKind {
    #[default]
    Scene,
    ChoiceHub,
    Puzzle,
    Checkpoint,
    Ending,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ValueType {
    Bool,
    Int,
    Text,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(untagged)]
pub enum StateValue {
    Bool(bool),
    Int(i64),
    Text(String),
}

impl StateValue {
    pub fn value_type(&self) -> ValueType {
        match self {
            StateValue::Bool(_) => ValueType::Bool,
            StateValue::Int(_) => ValueType::Int,
            StateValue::Text(_) => ValueType::Text,
        }
    }

    pub fn type_name(&self) -> &'static str {
        match self {
            StateValue::Bool(_) => "bool",
            StateValue::Int(_) => "int",
            StateValue::Text(_) => "text",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VariableDef {
    pub initial: StateValue,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct EditorPosition {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Dimensions {
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ImageFormat {
    Webp,
    Avif,
    Png,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImageVariant {
    pub width: u32,
    pub format: ImageFormat,
    pub url: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TileSlice {
    pub index: u32,
    pub y_offset: u32,
    pub width: u32,
    pub height: u32,
    pub thumbhash: String,
    pub variants: Vec<ImageVariant>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DialogueStyle {
    SpeechBubble,
    NarrationBox,
    NovelBox,
    SfxText,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct BubbleStyle {
    /// "oval" | "roundedRect" | "thought" | "shout" | "frameless"
    #[serde(default)]
    pub shape: String,
    /// "none" | "bottom" | "top" | "left" | "right"
    #[serde(default)]
    pub tail_side: String,
    #[serde(default)]
    pub tail_angle: f32,
    #[serde(default)]
    pub fill_color: String,
    #[serde(default)]
    pub stroke_color: String,
    #[serde(default)]
    pub stroke_width: f32,
    #[serde(default)]
    pub text_color: String,
    #[serde(default)]
    pub shadow: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_width_pct: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct BubblePreset {
    pub id: String,
    pub name: String,
    pub style: BubbleStyle,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct DialogueBoxTheme {
    /// "solid" | "gradient" | "glass" | "imageFrame"
    #[serde(default)]
    pub bg_type: String,
    #[serde(default)]
    pub bg_color: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bg_color_end: Option<String>,
    #[serde(default)]
    pub bg_opacity: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frame_image_url: Option<String>,
    #[serde(default)]
    pub border_color: String,
    #[serde(default)]
    pub border_width: f32,
    #[serde(default)]
    pub border_radius: f32,
    /// "sans" | "serif" | "mono" | "display" | "custom"
    #[serde(default)]
    pub font_family: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_font_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_font_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_size: Option<u32>,
    #[serde(default)]
    pub text_color: String,
    /// "left" | "center" | "right" | "inline"
    #[serde(default)]
    pub nameplate_pos: String,
    #[serde(default)]
    pub nameplate_bg: String,
    #[serde(default)]
    pub nameplate_text: String,
    #[serde(default)]
    pub bottom_offset: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct CharacterDef {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub voice_pitch: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub voice_blip_url: Option<String>,
    #[serde(default)]
    pub emotions: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct WeatherParams {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intensity: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speed: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wind: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opacity: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tint: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AudioChannel {
    Ambient,
    Bgm,
    Sfx,
    Voice,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum LayerContent {
    #[serde(rename_all = "camelCase")]
    TiledImage {
        asset_id: String,
        total_width: u32,
        total_height: u32,
        tiles: Vec<TileSlice>,
        #[serde(default)]
        parallax_factor: f32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        object_fit: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    Dialogue {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        speaker: Option<String>,
        text: String,
        style: DialogueStyle,
        anchor_x: f32,
        anchor_y: f32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        typing_speed_cps: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        voice_pitch: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        speaker_emotion: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        bubble_style: Option<BubbleStyle>,
    },
    #[serde(rename_all = "camelCase")]
    Audio {
        url: String,
        channel: AudioChannel,
        volume: f32,
        crossfade_ms: u32,
        loop_track: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        action: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        start_sec: Option<f32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        end_sec: Option<f32>,
    },
    #[serde(rename_all = "camelCase")]
    ChoiceOverlay {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        prompt: Option<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Layer {
    pub id: String,
    #[serde(default)]
    pub z_index: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visible_if: Option<Condition>,
    pub content: LayerContent,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum CompareOp {
    Eq,
    Neq,
    Gt,
    Gte,
    Lt,
    Lte,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Condition {
    #[serde(rename_all = "camelCase")]
    Compare {
        var: String,
        op: CompareOp,
        value: StateValue,
    },
    #[serde(rename_all = "camelCase")]
    And { conditions: Vec<Condition> },
    #[serde(rename_all = "camelCase")]
    Or { conditions: Vec<Condition> },
    #[serde(rename_all = "camelCase")]
    Not { condition: Box<Condition> },
}

impl Condition {
    pub fn compare(var: impl Into<String>, op: CompareOp, value: StateValue) -> Self {
        Self::Compare {
            var: var.into(),
            op,
            value,
        }
    }

    pub fn and(conditions: Vec<Condition>) -> Self {
        Self::And { conditions }
    }

    pub fn or(conditions: Vec<Condition>) -> Self {
        Self::Or { conditions }
    }

    pub fn not(condition: Condition) -> Self {
        Self::Not {
            condition: Box::new(condition),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum StateAction {
    #[serde(rename_all = "camelCase")]
    Set { var: String, value: StateValue },
    #[serde(rename_all = "camelCase")]
    Add { var: String, delta: i64 },
    #[serde(rename_all = "camelCase")]
    Sub { var: String, delta: i64 },
    #[serde(rename_all = "camelCase")]
    Toggle { var: String },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum TriggerEffect {
    #[serde(rename_all = "camelCase")]
    CrossfadeAudio {
        url: String,
        channel: AudioChannel,
        volume: f32,
        crossfade_ms: u32,
    },
    #[serde(rename_all = "camelCase")]
    RevealLayer { layer_id: String },
    #[serde(rename_all = "camelCase")]
    GpuTransform {
        layer_id: String,
        translate_y: f32,
        scale: f32,
        opacity: f32,
    },
    #[serde(rename_all = "camelCase")]
    MutateState { actions: Vec<StateAction> },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ViewportTrigger {
    pub id: String,
    pub scroll_progress: f32,
    #[serde(default)]
    pub once: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition: Option<Condition>,
    pub effect: TriggerEffect,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum SceneEffect {
    #[default]
    None,
    Crossfade,
    FadeBlack,
    ZoomIn,
    ZoomOut,
    ScreenShake,
    FlashWhite,
    SlideLeft,
    KenBurns,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct GuidedFrameRect {
    pub id: String,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct HotspotRect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

fn default_one_f32() -> f32 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SpriteKeyframe {
    pub time: f32,
    pub x: f32,
    pub y: f32,
    #[serde(default = "default_one_f32")]
    pub scale: f32,
    #[serde(default)]
    pub rotation: f32,
    #[serde(default = "default_one_f32")]
    pub opacity: f32,
    #[serde(default)]
    pub easing: String,
}

impl Default for SpriteKeyframe {
    fn default() -> Self {
        Self {
            time: 0.0,
            x: 0.5,
            y: 1.0,
            scale: 1.0,
            rotation: 0.0,
            opacity: 1.0,
            easing: "easeInOut".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct SceneSprite {
    pub id: String,
    #[serde(default)]
    pub character_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub character_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub emotion: Option<String>,
    pub image_url: String,
    #[serde(default)]
    pub slot: String,
    #[serde(default)]
    pub motion: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub x: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub y: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opacity: Option<f32>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub flip_x: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub z_order: Option<i32>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub foreground: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub keyframes: Vec<SpriteKeyframe>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct NodeAchievement {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub is_secret: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct PuzzleClueRect {
    pub id: String,
    #[serde(default)]
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub found_text: Option<String>,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct ScenePuzzle {
    /// "keypad" | "sequence" | "spotClue"
    pub kind: String,
    pub prompt: String,
    #[serde(default)]
    pub solution: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub clues: Vec<PuzzleClueRect>,
    #[serde(default)]
    pub max_attempts: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reward_var: Option<String>,
}

fn is_false(b: &bool) -> bool {
    !*b
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct SceneNode {
    pub id: String,
    pub title: String,
    pub kind: NodeKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub render_mode_override: Option<RenderMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scene_effect: Option<SceneEffect>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub achievement: Option<NodeAchievement>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub puzzle: Option<ScenePuzzle>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub is_teaser: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub teaser_caption: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sprites: Vec<SceneSprite>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub camera_keyframes: Vec<SpriteKeyframe>,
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
    pub strip_bg_color: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub progressive_reveal: bool,
    #[serde(default)]
    pub editor_pos: EditorPosition,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dimensions: Option<Dimensions>,
    #[serde(default)]
    pub layers: Vec<Layer>,
    #[serde(default)]
    pub on_enter_actions: Vec<StateAction>,
    #[serde(default)]
    pub viewport_triggers: Vec<ViewportTrigger>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum EdgeTrigger {
    #[default]
    Next,
    #[serde(rename_all = "camelCase")]
    Choice {
        label: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        hint: Option<String>,
    },
    AutoCondition,
    PuzzleSuccess,
    PuzzleFailure,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct StoryEdge {
    pub id: String,
    pub from: String,
    pub to: String,
    pub trigger: EdgeTrigger,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition: Option<Condition>,
    #[serde(default)]
    pub actions: Vec<StateAction>,
    /// Higher priority edges are evaluated first.
    #[serde(default)]
    pub priority: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hotspot: Option<HotspotRect>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct LocalizedDialogue {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speaker: Option<String>,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct LocalizedChoice {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct GraphLocalePack {
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub node_titles: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub dialogues: BTreeMap<String, LocalizedDialogue>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub choices: BTreeMap<String, LocalizedChoice>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct StoryGraph {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    pub entry_node_id: String,
    pub render_mode: RenderMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comic_submode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_aspect: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub cover_spread_offset: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub screentone_crisp: bool,
    #[serde(default)]
    pub variables: BTreeMap<String, VariableDef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub characters: Vec<CharacterDef>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dialogue_theme: Option<DialogueBoxTheme>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bubble_presets: Vec<BubblePreset>,
    #[serde(default)]
    pub nodes: Vec<SceneNode>,
    #[serde(default)]
    pub edges: Vec<StoryEdge>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub locales: BTreeMap<String, GraphLocalePack>,
}
