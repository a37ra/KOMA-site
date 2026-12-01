use koma_core::{
    validate_graph, AudioChannel, CompareOp, Condition, DialogueStyle, EdgeTrigger,
    GraphLocalePack, ImageFormat, ImageVariant, Layer, LayerContent,
    LocalizedChoice, LocalizedDialogue, NodeKind, RenderMode, RuntimeSession, SceneNode, Severity,
    StateAction, StateValue, StoryEdge, StoryGraph, TileSlice, TriggerEffect, VariableDef,
    ViewportTrigger,
};
use std::collections::BTreeMap;

fn make_node(id: &str, kind: NodeKind) -> SceneNode {
    SceneNode {
        id: id.to_string(),
        title: format!("Node {id}"),
        kind,
        ..Default::default()
    }
}

fn make_edge(id: &str, from: &str, to: &str, trigger: EdgeTrigger) -> StoryEdge {
    StoryEdge {
        id: id.to_string(),
        from: from.to_string(),
        to: to.to_string(),
        trigger,
        ..Default::default()
    }
}

#[test]
fn test_all_six_render_modes_and_hybrid_override() {
    for mode in [
        RenderMode::MangaPagedRtl,
        RenderMode::ComicPagedLtr,
        RenderMode::ManhwaScroll,
        RenderMode::VisualNovel,
        RenderMode::HybridComic,
        RenderMode::LightNovel,
    ] {
        let mut n1 = make_node("start", NodeKind::Scene);
        n1.layers.push(Layer {
            id: "bg".to_string(),
            z_index: 0,
            visible_if: None,
            content: LayerContent::TiledImage {
                asset_id: "asset-1".to_string(),
                total_width: 800,
                total_height: 1152,
                tiles: vec![TileSlice {
                    index: 0,
                    y_offset: 0,
                    width: 800,
                    height: 1152,
                    thumbhash: "1QcSHQRnh493V4dIh4e3h3aAeA==".to_string(),
                    variants: vec![ImageVariant {
                        width: 800,
                        format: ImageFormat::Webp,
                        url: "/media/tile_0_800w.webp".to_string(),
                        bytes: 42_000,
                    }],
                }],
                parallax_factor: 0.0,
                object_fit: Some("contain".to_string()),
            },
        });
        let mut n2 = make_node("end", NodeKind::Ending);
        if mode == RenderMode::ManhwaScroll {
            n2.render_mode_override = Some(RenderMode::VisualNovel);
        }
        let graph = StoryGraph {
            schema_version: 1,
            entry_node_id: "start".to_string(),
            render_mode: mode,
            variables: BTreeMap::new(),
            nodes: vec![n1, n2],
            edges: vec![make_edge("e1", "start", "end", EdgeTrigger::Next)],
            locales: BTreeMap::new(),
            ..Default::default()
        };

        let report = validate_graph(&graph);
        assert!(report.is_valid, "mode {:?} failed: {:?}", mode, report.diagnostics);

        let mut session = RuntimeSession::new(graph).unwrap();
        let snap1 = session.snapshot().unwrap();
        assert_eq!(snap1.effective_render_mode, mode);
        assert!(snap1.can_advance_next);

        let snap2 = session.advance_next().unwrap();
        assert!(snap2.is_ending);
        if mode == RenderMode::ManhwaScroll {
            assert_eq!(snap2.effective_render_mode, RenderMode::VisualNovel);
        } else {
            assert_eq!(snap2.effective_render_mode, mode);
        }
    }
}

#[test]
fn test_branching_variables_triggers_and_step_back() {
    let mut vars = BTreeMap::new();
    vars.insert(
        "trust".to_string(),
        VariableDef {
            initial: StateValue::Int(1),
            description: Some("Spirit trust".to_string()),
        },
    );
    vars.insert(
        "has_key".to_string(),
        VariableDef {
            initial: StateValue::Bool(false),
            description: None,
        },
    );

    let mut hub = make_node("hub", NodeKind::ChoiceHub);
    hub.layers.push(Layer {
        id: "secret_hint".to_string(),
        z_index: 2,
        visible_if: Some(Condition::compare("has_key", CompareOp::Eq, StateValue::Bool(true))),
        content: LayerContent::Dialogue {
            speaker: Some("Lantern".to_string()),
            text: "A hidden keyhole glows.".to_string(),
            style: DialogueStyle::NovelBox,
            anchor_x: 0.5,
            anchor_y: 0.8,
            typing_speed_cps: Some(40),
            voice_pitch: None,
            speaker_emotion: None,
            bubble_style: None,
        },
    });
    hub.viewport_triggers.push(ViewportTrigger {
        id: "t_ambient".to_string(),
        scroll_progress: 0.5,
        once: true,
        condition: None,
        effect: TriggerEffect::MutateState {
            actions: vec![StateAction::Add {
                var: "trust".to_string(),
                delta: 2,
            }],
        },
    });
    hub.viewport_triggers.push(ViewportTrigger {
        id: "t_audio".to_string(),
        scroll_progress: 0.75,
        once: false,
        condition: None,
        effect: TriggerEffect::CrossfadeAudio {
            url: "/audio/forest.ogg".to_string(),
            channel: AudioChannel::Ambient,
            volume: 0.6,
            crossfade_ms: 800,
        },
    });

    let end_good = make_node("end_good", NodeKind::Ending);
    let end_normal = make_node("end_normal", NodeKind::Ending);

    let mut e_secret = make_edge(
        "choose_secret",
        "hub",
        "end_good",
        EdgeTrigger::Choice {
            label: "Open the shrine gate".to_string(),
            hint: Some("Requires trust >= 3".to_string()),
        },
    );
    e_secret.condition = Some(Condition::compare("trust", CompareOp::Gte, StateValue::Int(3)));
    e_secret.actions.push(StateAction::Toggle {
        var: "has_key".to_string(),
    });
    e_secret.priority = 10;

    let e_normal = make_edge(
        "choose_leave",
        "hub",
        "end_normal",
        EdgeTrigger::Choice {
            label: "Walk away".to_string(),
            hint: None,
        },
    );

    let graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "hub".to_string(),
        render_mode: RenderMode::VisualNovel,
        variables: vars,
        nodes: vec![hub, end_good, end_normal],
        edges: vec![e_secret, e_normal],
        locales: BTreeMap::new(),
        ..Default::default()
    };

    let report = validate_graph(&graph);
    assert!(report.is_valid, "unexpected errors: {:?}", report.diagnostics);

    let mut session = RuntimeSession::new(graph).unwrap();
    let s0 = session.snapshot().unwrap();
    assert_eq!(s0.available_choices.len(), 1);
    assert_eq!(s0.available_choices[0].edge_id, "choose_leave");
    assert!(!s0.can_step_back);

    let trig1 = session.fire_viewport_trigger("t_ambient").unwrap();
    assert!(trig1.fired);
    assert_eq!(trig1.snapshot.state.get("trust"), Some(&StateValue::Int(3)));
    assert_eq!(trig1.snapshot.available_choices.len(), 2);

    let trig2 = session.fire_viewport_trigger("t_ambient").unwrap();
    assert!(!trig2.fired);
    assert_eq!(trig2.snapshot.state.get("trust"), Some(&StateValue::Int(3)));

    let s1 = session.choose("choose_secret").unwrap();
    assert_eq!(s1.current_node_id, "end_good");
    assert_eq!(s1.state.get("has_key"), Some(&StateValue::Bool(true)));
    assert!(s1.is_ending);
    assert!(s1.can_step_back);

    let back = session.step_back().unwrap();
    assert_eq!(back.current_node_id, "hub");
    assert_eq!(back.state.get("has_key"), Some(&StateValue::Bool(false)));
    assert_eq!(back.state.get("trust"), Some(&StateValue::Int(3)));
}

#[test]
fn test_seam_1_branch_map_jump_restores_checkpoints_and_derives_unvisited_paths() {
    let mut vars = BTreeMap::new();
    vars.insert(
        "clues".to_string(),
        VariableDef {
            initial: StateValue::Int(0),
            description: None,
        },
    );
    vars.insert(
        "badge".to_string(),
        VariableDef {
            initial: StateValue::Bool(false),
            description: None,
        },
    );

    let intro = make_node("intro", NodeKind::Scene);
    let mut lab = make_node("lab", NodeKind::Scene);
    lab.on_enter_actions.push(StateAction::Add {
        var: "clues".to_string(),
        delta: 2,
    });
    lab.on_enter_actions.push(StateAction::Set {
        var: "badge".to_string(),
        value: StateValue::Bool(true),
    });

    let gate = make_node("gate", NodeKind::ChoiceHub);
    let secret_end = make_node("secret_end", NodeKind::Ending);
    let normal_end = make_node("normal_end", NodeKind::Ending);

    let e1 = make_edge("e_intro_lab", "intro", "lab", EdgeTrigger::Next);
    let e2 = make_edge("e_lab_gate", "lab", "gate", EdgeTrigger::Next);

    let mut e_secret = make_edge(
        "e_gate_secret",
        "gate",
        "secret_end",
        EdgeTrigger::Choice {
            label: "Use badge & clues".to_string(),
            hint: None,
        },
    );
    e_secret.condition = Some(Condition::and(vec![
        Condition::compare("clues", CompareOp::Gte, StateValue::Int(2)),
        Condition::compare("badge", CompareOp::Eq, StateValue::Bool(true)),
    ]));

    let mut e_normal = make_edge(
        "e_gate_normal",
        "gate",
        "normal_end",
        EdgeTrigger::Choice {
            label: "Retreat".to_string(),
            hint: None,
        },
    );
    // Suppose retreating resets clues to 0!
    e_normal.actions.push(StateAction::Set {
        var: "clues".to_string(),
        value: StateValue::Int(0),
    });

    let mut locales = BTreeMap::new();
    let mut en_pack = GraphLocalePack::default();
    en_pack
        .node_titles
        .insert("gate".to_string(), "Security Gate".to_string());
    en_pack.choices.insert(
        "e_gate_secret".to_string(),
        LocalizedChoice {
            label: "Unlock Vault".to_string(),
            hint: Some("Badge verified".to_string()),
        },
    );
    en_pack.dialogues.insert(
        "d1".to_string(),
        LocalizedDialogue {
            speaker: Some("AI".to_string()),
            text: "Welcome".to_string(),
        },
    );
    locales.insert("en".to_string(), en_pack);

    let graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "intro".to_string(),
        render_mode: RenderMode::HybridComic,
        variables: vars,
        nodes: vec![intro, lab, gate, secret_end, normal_end],
        edges: vec![e1, e2, e_secret, e_normal],
        locales,
        ..Default::default()
    };

    // Case A: Play through intro -> lab -> gate -> normal_end (where clues became 0),
    // then jump back to "gate" via Branch Map: "gate" MUST restore clues=2, badge=true!
    let mut session = RuntimeSession::new(graph.clone()).unwrap();
    session.advance_next().unwrap(); // -> lab (clues=2, badge=true)
    session.advance_next().unwrap(); // -> gate (clues=2, badge=true)
    let end_snap = session.choose("e_gate_normal").unwrap();
    assert_eq!(end_snap.state.get("clues"), Some(&StateValue::Int(0)));

    let jumped = session.jump_to_node("gate").unwrap();
    assert_eq!(jumped.current_node_id, "gate");
    assert_eq!(jumped.state.get("clues"), Some(&StateValue::Int(2)));
    assert_eq!(jumped.state.get("badge"), Some(&StateValue::Bool(true)));
    assert_eq!(jumped.available_choices.len(), 2, "secret choice must remain unlocked after jump!");

    // Verify save/restore + locale switching
    let save = session.export_save();
    let mut fresh = RuntimeSession::new(graph.clone()).unwrap();
    let restored = fresh.restore_save(save).unwrap();
    assert_eq!(restored.current_node_id, "gate");
    assert_eq!(restored.available_choices.len(), 2);

    let en_snap = fresh.set_locale(Some("en".to_string())).unwrap();
    assert_eq!(en_snap.title, "Security Gate");
    assert_eq!(en_snap.available_choices[0].label, "Unlock Vault");

    // Case B: Cold jump directly to "gate" on a brand-new session without prior checkpoints!
    // BFS simulator must derive clues=2, badge=true along intro -> lab -> gate!
    let mut cold = RuntimeSession::new(graph).unwrap();
    let cold_jump = cold.jump_to_node("gate").unwrap();
    assert_eq!(cold_jump.state.get("clues"), Some(&StateValue::Int(2)));
    assert_eq!(cold_jump.state.get("badge"), Some(&StateValue::Bool(true)));
    assert_eq!(cold_jump.available_choices.len(), 2);
}

#[test]
fn test_validator_detects_dead_ends_and_unreachable_nodes() {
    let graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "start".to_string(),
        render_mode: RenderMode::HybridComic,
        variables: BTreeMap::new(),
        nodes: vec![
            make_node("start", NodeKind::Scene),
            make_node("dead", NodeKind::Scene),
            make_node("orphan", NodeKind::Ending),
        ],
        edges: vec![make_edge("e1", "start", "dead", EdgeTrigger::Next)],
        locales: BTreeMap::new(),
        ..Default::default()
    };

    let report = validate_graph(&graph);
    assert!(!report.is_valid);

    let codes: Vec<&str> = report.diagnostics.iter().map(|d| d.code.as_str()).collect();
    assert!(codes.contains(&"DEAD_END_NODE"), "codes: {codes:?}");
    assert!(codes.contains(&"UNREACHABLE_NODE"), "codes: {codes:?}");
    assert!(codes.contains(&"NO_REACHABLE_ENDING"), "codes: {codes:?}");

    let unreachable = report
        .diagnostics
        .iter()
        .find(|d| d.code == "UNREACHABLE_NODE")
        .unwrap();
    assert_eq!(unreachable.severity, Severity::Warning);
    assert_eq!(unreachable.node_ids, vec!["orphan".to_string()]);
}

#[test]
fn test_validator_tarjan_detects_infinite_loop_trap_and_revisitable_cycle() {
    let trap_graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "start".to_string(),
        render_mode: RenderMode::VisualNovel,
        variables: BTreeMap::new(),
        nodes: vec![
            make_node("start", NodeKind::ChoiceHub),
            make_node("trap_a", NodeKind::Scene),
            make_node("trap_b", NodeKind::Scene),
            make_node("ending", NodeKind::Ending),
        ],
        edges: vec![
            make_edge(
                "to_trap",
                "start",
                "trap_a",
                EdgeTrigger::Choice {
                    label: "Enter maze".to_string(),
                    hint: None,
                },
            ),
            make_edge(
                "to_end",
                "start",
                "ending",
                EdgeTrigger::Choice {
                    label: "Go home".to_string(),
                    hint: None,
                },
            ),
            make_edge("loop_1", "trap_a", "trap_b", EdgeTrigger::Next),
            make_edge("loop_2", "trap_b", "trap_a", EdgeTrigger::Next),
        ],
        locales: BTreeMap::new(),
        ..Default::default()
    };

    let trap_report = validate_graph(&trap_graph);
    assert!(!trap_report.is_valid);
    let trap_diag = trap_report
        .diagnostics
        .iter()
        .find(|d| d.code == "INFINITE_LOOP_TRAP")
        .expect("expected INFINITE_LOOP_TRAP");
    assert_eq!(trap_diag.severity, Severity::Error);
    assert!(trap_diag.node_ids.contains(&"trap_a".to_string()));
    assert!(trap_diag.node_ids.contains(&"trap_b".to_string()));

    let revisitable_graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "hub".to_string(),
        render_mode: RenderMode::VisualNovel,
        variables: BTreeMap::new(),
        nodes: vec![
            make_node("hub", NodeKind::ChoiceHub),
            make_node("inspect", NodeKind::Scene),
            make_node("ending", NodeKind::Ending),
        ],
        edges: vec![
            make_edge(
                "c_inspect",
                "hub",
                "inspect",
                EdgeTrigger::Choice {
                    label: "Inspect desk".to_string(),
                    hint: None,
                },
            ),
            make_edge("c_back", "inspect", "hub", EdgeTrigger::Next),
            make_edge(
                "c_exit",
                "hub",
                "ending",
                EdgeTrigger::Choice {
                    label: "Leave room".to_string(),
                    hint: None,
                },
            ),
        ],
        locales: BTreeMap::new(),
        ..Default::default()
    };

    let rev_report = validate_graph(&revisitable_graph);
    assert!(rev_report.is_valid, "revisitable cycle should be valid: {:?}", rev_report.diagnostics);
    let rev_diag = rev_report
        .diagnostics
        .iter()
        .find(|d| d.code == "REVISITABLE_CYCLE")
        .expect("expected REVISITABLE_CYCLE");
    assert_eq!(rev_diag.severity, Severity::Info);
}

#[test]
fn test_validator_detects_unconditional_auto_cycle_and_variable_type_errors() {
    let mut vars = BTreeMap::new();
    vars.insert(
        "flag".to_string(),
        VariableDef {
            initial: StateValue::Bool(false),
            description: None,
        },
    );

    let mut start = make_node("start", NodeKind::Scene);
    start.on_enter_actions.push(StateAction::Add {
        var: "flag".to_string(),
        delta: 1,
    });

    let mut e1 = make_edge("e_auto1", "start", "mid", EdgeTrigger::AutoCondition);
    e1.condition = None;
    let mut e2 = make_edge("e_auto2", "mid", "start", EdgeTrigger::AutoCondition);
    e2.condition = None;

    let mut e_next_uncond = make_edge("e_uncond", "mid", "end", EdgeTrigger::Next);
    e_next_uncond.priority = 10;
    let mut e_next_shadowed = make_edge("e_shadowed", "mid", "end", EdgeTrigger::Next);
    e_next_shadowed.priority = 1;
    e_next_shadowed.condition = Some(Condition::compare(
        "ghost_var",
        CompareOp::Eq,
        StateValue::Int(5),
    ));

    let graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "start".to_string(),
        render_mode: RenderMode::HybridComic,
        variables: vars,
        nodes: vec![
            start,
            make_node("mid", NodeKind::Scene),
            make_node("end", NodeKind::Ending),
        ],
        edges: vec![e1, e2, e_next_uncond, e_next_shadowed],
        locales: BTreeMap::new(),
        ..Default::default()
    };

    let report = validate_graph(&graph);
    assert!(!report.is_valid);
    let codes: Vec<&str> = report.diagnostics.iter().map(|d| d.code.as_str()).collect();
    assert!(codes.contains(&"VARIABLE_TYPE_MISMATCH"), "codes: {codes:?}");
    assert!(codes.contains(&"UNDECLARED_VARIABLE"), "codes: {codes:?}");
    assert!(codes.contains(&"UNCONDITIONAL_AUTO_CYCLE"), "codes: {codes:?}");
    assert!(codes.contains(&"SHADOWED_EDGE"), "codes: {codes:?}");
}

#[test]
fn test_puzzle_node_success_failure_and_reward_var() {
    let mut vars = BTreeMap::new();
    vars.insert(
        "vault_unlocked".to_string(),
        VariableDef {
            initial: StateValue::Bool(false),
            description: Some("Vault opened".to_string()),
        },
    );

    let mut puz_node = make_node("vault", NodeKind::Puzzle);
    puz_node.puzzle = Some(koma_core::ScenePuzzle {
        kind: "keypad".to_string(),
        prompt: "Введите код от люка наблюдателя".to_string(),
        solution: "2049".to_string(),
        hint: Some("Год запуска купола".to_string()),
        options: Vec::new(),
        clues: Vec::new(),
        max_attempts: 3,
        reward_var: Some("vault_unlocked".to_string()),
    });

    let graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "vault".to_string(),
        render_mode: RenderMode::VisualNovel,
        variables: vars,
        nodes: vec![
            puz_node,
            make_node("secret_room", NodeKind::Ending),
            make_node("alarm_ending", NodeKind::Ending),
        ],
        edges: vec![
            make_edge("e_ok", "vault", "secret_room", EdgeTrigger::PuzzleSuccess),
            make_edge("e_fail", "vault", "alarm_ending", EdgeTrigger::PuzzleFailure),
        ],
        locales: BTreeMap::new(),
        ..Default::default()
    };

    let rep = validate_graph(&graph);
    assert!(rep.is_valid, "diagnostics: {:?}", rep.diagnostics);

    let mut sess = RuntimeSession::new(graph.clone()).unwrap();
    let snap0 = sess.snapshot().unwrap();
    assert_eq!(snap0.kind, NodeKind::Puzzle);
    assert!(!snap0.can_advance_next);
    assert!(snap0.has_puzzle_failure_edge);
    assert_eq!(snap0.puzzle.as_ref().unwrap().solution, "2049");

    // Solve puzzle -> reward_var becomes true and transitions to secret_room
    let snap_ok = sess.resolve_puzzle(true).unwrap();
    assert_eq!(snap_ok.current_node_id, "secret_room");
    assert_eq!(snap_ok.state.get("vault_unlocked"), Some(&StateValue::Bool(true)));

    // Step back & fail puzzle -> transitions to alarm_ending without unlocking var
    let _ = sess.step_back().unwrap();
    let snap_fail = sess.resolve_puzzle(false).unwrap();
    assert_eq!(snap_fail.current_node_id, "alarm_ending");
    assert_eq!(snap_fail.state.get("vault_unlocked"), Some(&StateValue::Bool(false)));
}

#[test]
fn test_transactional_rollback_restore_save_guards_and_traversed_edges() {
    let mut vars = BTreeMap::new();
    vars.insert(
        "score".to_string(),
        VariableDef {
            initial: StateValue::Int(10),
            description: None,
        },
    );

    let mut hub = make_node("hub", NodeKind::ChoiceHub);
    hub.layers.push(Layer {
        id: "d1".to_string(),
        z_index: 1,
        visible_if: None,
        content: LayerContent::Dialogue {
            speaker: Some("Guide".to_string()),
            text: "Choose a path.".to_string(),
            style: DialogueStyle::NovelBox,
            anchor_x: 0.5,
            anchor_y: 0.8,
            typing_speed_cps: None,
            voice_pitch: None,
            speaker_emotion: None,
            bubble_style: None,
        },
    });

    let mut loop_node = make_node("loop_node", NodeKind::Scene);
    loop_node.on_enter_actions.push(StateAction::Add {
        var: "score".to_string(),
        delta: 99,
    });

    let end_a = make_node("end_a", NodeKind::Ending);
    let end_b = make_node("end_b", NodeKind::Ending);

    let mut e_broken = make_edge(
        "e_broken",
        "hub",
        "loop_node",
        EdgeTrigger::Choice {
            label: "Broken auto loop".to_string(),
            hint: None,
        },
    );
    e_broken.actions.push(StateAction::Add {
        var: "score".to_string(),
        delta: 5,
    });

    // Self auto-hop exceeds MAX_AUTO_HOPS -> must roll back state, node, history, and backlog!
    let e_inf = make_edge("e_inf", "loop_node", "loop_node", EdgeTrigger::AutoCondition);
    let e_a = make_edge(
        "e_a",
        "hub",
        "end_a",
        EdgeTrigger::Choice {
            label: "Path A".to_string(),
            hint: None,
        },
    );
    let e_b = make_edge(
        "e_b",
        "hub",
        "end_b",
        EdgeTrigger::Choice {
            label: "Path B".to_string(),
            hint: None,
        },
    );

    let mut graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "hub".to_string(),
        render_mode: RenderMode::VisualNovel,
        variables: vars,
        nodes: vec![hub, loop_node, end_a, end_b],
        edges: vec![e_broken, e_inf, e_a, e_b],
        locales: BTreeMap::new(),
        ..Default::default()
    };

    let mut sess = RuntimeSession::new(graph.clone()).unwrap();
    // Non-puzzle node must reject resolve_puzzle
    assert!(sess.resolve_puzzle(true).is_err());
    // Reader jump (`allow_unvisited = false`) must reject unvisited node without checkpoint
    assert!(sess.jump_to_node_checked("end_a", false).is_err());

    // Failed transition must roll back all mutations atomically
    assert!(sess.choose("e_broken").is_err());
    let snap_after_err = sess.snapshot().unwrap();
    assert_eq!(snap_after_err.current_node_id, "hub");
    assert_eq!(snap_after_err.state.get("score"), Some(&StateValue::Int(10)));
    assert!(!snap_after_err.can_step_back);

    // Traverse Path A -> only edge e_a is unlocked in branch_map (not e_b!)
    sess.choose("e_a").unwrap();
    let bmap = sess.branch_map();
    let edge_a = bmap.edges.iter().find(|e| e.id == "e_a").unwrap();
    let edge_b = bmap.edges.iter().find(|e| e.id == "e_b").unwrap();
    assert!(edge_a.is_unlocked);
    assert!(!edge_b.is_unlocked);

    // Export save, add a new variable to graph, restore save:
    // history must be cleared (`can_step_back == false`) and new var merged into checkpoints!
    let save = sess.export_save();
    graph.variables.insert(
        "new_flag".to_string(),
        VariableDef {
            initial: StateValue::Bool(true),
            description: None,
        },
    );
    let mut sess2 = RuntimeSession::new(graph).unwrap();
    sess2.choose("e_b").unwrap();
    assert!(sess2.snapshot().unwrap().can_step_back);
    let restored = sess2.restore_save(save).unwrap();
    assert!(!restored.can_step_back, "restore_save must clear old undo history");
    let jumped_hub = sess2.jump_to_node_checked("hub", false).unwrap();
    assert_eq!(
        jumped_hub.state.get("new_flag"),
        Some(&StateValue::Bool(true)),
        "new graph variable must be merged into restored checkpoints"
    );
}

#[test]
fn test_schema_and_validator_hardening_checks() {
    // 1. Float & null StateValue deserialization + default bgOpacity = 0.92
    let raw_json = r#"{
        "entryNodeId": "s1",
        "renderMode": "visualNovel",
        "variables": {
            "floatVar": { "initial": 3.7 },
            "nullVar": { "initial": null }
        },
        "dialogueTheme": { "bgType": "solid" },
        "nodes": [{
            "id": "s1",
            "title": "Start",
            "kind": "puzzle",
            "puzzle": { "kind": "unknownKind", "prompt": "?", "solution": "1" },
            "layers": [
                { "id": "dup", "zIndex": 0, "content": { "type": "choiceOverlay" } },
                { "id": "dup", "zIndex": 1, "visibleIf": { "type": "and", "conditions": [] }, "content": { "type": "choiceOverlay" } }
            ]
        }],
        "edges": []
    }"#;

    let mut parsed: StoryGraph = serde_json::from_str(raw_json).unwrap();
    assert_eq!(parsed.variables["floatVar"].initial, StateValue::Int(4));
    assert_eq!(parsed.variables["nullVar"].initial, StateValue::Int(0));
    assert!((parsed.dialogue_theme.as_ref().unwrap().bg_opacity - 0.92).abs() < 1e-5);

    let report = validate_graph(&parsed);
    let codes: Vec<&str> = report.diagnostics.iter().map(|d| d.code.as_str()).collect();
    assert!(codes.contains(&"DUPLICATE_LAYER_ID"), "codes: {codes:?}");
    assert!(codes.contains(&"INVALID_PUZZLE_KIND"), "codes: {codes:?}");
    assert!(codes.contains(&"EMPTY_CONDITION_GROUP"), "codes: {codes:?}");

    parsed.schema_version = 99;
    let bad_ver = validate_graph(&parsed);
    assert!(bad_ver
        .diagnostics
        .iter()
        .any(|d| d.code == "UNSUPPORTED_SCHEMA_VERSION"));
    assert!(RuntimeSession::new(parsed).is_err());
}
