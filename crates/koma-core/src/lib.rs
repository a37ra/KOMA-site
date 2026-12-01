pub mod engine;
pub mod schema;
pub mod validator;

#[cfg(target_arch = "wasm32")]
pub mod wasm;

pub use engine::{
    AvailableChoice, BranchMapEdge, BranchMapNode, BranchMapSnapshot, DialogueLogEntry,
    EngineError, NodeCheckpoint, RuntimeSession, RuntimeSnapshot, SessionSaveData,
    TriggerFiredResult, ViewportTriggerStatus,
};
pub use schema::{
    AudioChannel, BubblePreset, BubbleStyle, CharacterDef, ChatMessageItem, CompareOp, Condition,
    DialogueBoxTheme, DialogueStyle, Dimensions, EdgeTrigger, EditorPosition, GlossaryEntry,
    GraphLocalePack, GuidedFrameRect, HotspotRect, ImageFormat, ImageVariant, Layer, LayerContent,
    LocalizedChoice, LocalizedDialogue, LocalizedPuzzle, NodeAchievement, NodeKind, PuzzleClueRect,
    RenderMode, ReviewPin, SceneEffect, SceneNode, ScenePuzzle, SceneSprite, SpriteKeyframe,
    StateAction, StateValue, StoryEdge, StoryGraph, TileSlice, TriggerEffect, ValueType,
    VariableDef, ViewportTrigger, WeatherParams,
};
pub use validator::{
    validate_graph, validate_graph_json_str, Diagnostic, GraphStats, Severity, ValidationReport,
};
