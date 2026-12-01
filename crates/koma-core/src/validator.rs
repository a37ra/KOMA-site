use crate::schema::{
    Condition, EdgeTrigger, NodeKind, StateAction, StoryEdge, StoryGraph, TriggerEffect, ValueType,
    VariableDef,
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Severity {
    Error,
    Warning,
    Info,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub code: String,
    pub severity: Severity,
    pub message: String,
    #[serde(default)]
    pub node_ids: Vec<String>,
    #[serde(default)]
    pub edge_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct GraphStats {
    pub node_count: usize,
    pub edge_count: usize,
    pub reachable_nodes: usize,
    pub ending_count: usize,
    pub branch_points: usize,
    pub cycle_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ValidationReport {
    pub is_valid: bool,
    pub stats: GraphStats,
    pub diagnostics: Vec<Diagnostic>,
}

impl ValidationReport {
    fn from_parts(stats: GraphStats, diagnostics: Vec<Diagnostic>) -> Self {
        let is_valid = !diagnostics.iter().any(|d| d.severity == Severity::Error);
        Self {
            is_valid,
            stats,
            diagnostics,
        }
    }
}

pub fn validate_graph_json_str(graph_json: &str) -> Result<ValidationReport, serde_json::Error> {
    let graph: StoryGraph = serde_json::from_str(graph_json)?;
    Ok(validate_graph(&graph))
}

pub fn validate_graph(graph: &StoryGraph) -> ValidationReport {
    let mut diagnostics = Vec::new();
    let mut stats = GraphStats {
        node_count: graph.nodes.len(),
        edge_count: graph.edges.len(),
        ..GraphStats::default()
    };

    if graph.schema_version == 0 || graph.schema_version > 1 {
        diagnostics.push(Diagnostic {
            code: "UNSUPPORTED_SCHEMA_VERSION".to_string(),
            severity: Severity::Error,
            message: format!(
                "Unsupported schema_version {} (supported: 1).",
                graph.schema_version
            ),
            node_ids: Vec::new(),
            edge_ids: Vec::new(),
        });
    }

    if graph.nodes.is_empty() {
        diagnostics.push(Diagnostic {
            code: "EMPTY_GRAPH".to_string(),
            severity: Severity::Error,
            message: "Story graph has no scene nodes.".to_string(),
            node_ids: Vec::new(),
            edge_ids: Vec::new(),
        });
        return ValidationReport::from_parts(stats, diagnostics);
    }

    // 1. Check duplicate node IDs and index nodes
    let mut node_map: HashMap<&str, usize> = HashMap::with_capacity(graph.nodes.len());
    let mut seen_dup_nodes: HashSet<&str> = HashSet::new();
    for (idx, node) in graph.nodes.iter().enumerate() {
        if node.id.trim().is_empty() {
            diagnostics.push(Diagnostic {
                code: "EMPTY_NODE_ID".to_string(),
                severity: Severity::Error,
                message: format!("Node at index {idx} has an empty id."),
                node_ids: Vec::new(),
                edge_ids: Vec::new(),
            });
            continue;
        }
        if node_map.insert(node.id.as_str(), idx).is_some()
            && seen_dup_nodes.insert(node.id.as_str())
        {
            diagnostics.push(Diagnostic {
                code: "DUPLICATE_NODE_ID".to_string(),
                severity: Severity::Error,
                message: format!("Duplicate node id '{}'.", node.id),
                node_ids: vec![node.id.clone()],
                edge_ids: Vec::new(),
            });
        }
    }

    // 2. Check duplicate edge IDs and dangling edges
    let mut edge_ids_seen: HashSet<&str> = HashSet::with_capacity(graph.edges.len());
    let mut dup_edge_ids: HashSet<&str> = HashSet::new();
    let mut valid_edges: Vec<(usize, &StoryEdge)> = Vec::with_capacity(graph.edges.len());

    for (idx, edge) in graph.edges.iter().enumerate() {
        if edge.id.trim().is_empty() {
            diagnostics.push(Diagnostic {
                code: "EMPTY_EDGE_ID".to_string(),
                severity: Severity::Error,
                message: format!("Edge at index {idx} has an empty id."),
                node_ids: Vec::new(),
                edge_ids: Vec::new(),
            });
        } else if !edge_ids_seen.insert(edge.id.as_str())
            && dup_edge_ids.insert(edge.id.as_str())
        {
            diagnostics.push(Diagnostic {
                code: "DUPLICATE_EDGE_ID".to_string(),
                severity: Severity::Error,
                message: format!("Duplicate edge id '{}'.", edge.id),
                node_ids: Vec::new(),
                edge_ids: vec![edge.id.clone()],
            });
        }

        let from_exists = node_map.contains_key(edge.from.as_str());
        let to_exists = node_map.contains_key(edge.to.as_str());
        if !from_exists || !to_exists {
            let mut missing_nodes = Vec::new();
            if !from_exists {
                missing_nodes.push(edge.from.clone());
            }
            if !to_exists && edge.to != edge.from {
                missing_nodes.push(edge.to.clone());
            }
            diagnostics.push(Diagnostic {
                code: "DANGLING_EDGE".to_string(),
                severity: Severity::Error,
                message: format!(
                    "Edge '{}' references non-existent node(s) ({} -> {}).",
                    edge.id, edge.from, edge.to
                ),
                node_ids: missing_nodes,
                edge_ids: vec![edge.id.clone()],
            });
        } else {
            valid_edges.push((idx, edge));
        }
    }

    // 3. Validate variable references, puzzle kinds, duplicate layer/sprite IDs across nodes
    for node in &graph.nodes {
        let mut seen_layer_ids: HashSet<&str> = HashSet::new();
        for layer in &node.layers {
            if !layer.id.trim().is_empty() && !seen_layer_ids.insert(layer.id.as_str()) {
                diagnostics.push(Diagnostic {
                    code: "DUPLICATE_LAYER_ID".to_string(),
                    severity: Severity::Error,
                    message: format!(
                        "Duplicate layer id '{}' inside node '{}'.",
                        layer.id, node.id
                    ),
                    node_ids: vec![node.id.clone()],
                    edge_ids: Vec::new(),
                });
            }
        }
        if let Some(ref puz) = node.puzzle {
            if !matches!(puz.kind.as_str(), "keypad" | "sequence" | "spotClue") {
                diagnostics.push(Diagnostic {
                    code: "INVALID_PUZZLE_KIND".to_string(),
                    severity: Severity::Error,
                    message: format!(
                        "Unsupported puzzle kind '{}' on node '{}' (expected keypad, sequence, or spotClue).",
                        puz.kind, node.id
                    ),
                    node_ids: vec![node.id.clone()],
                    edge_ids: Vec::new(),
                });
            }
            if let Some(ref rv) = puz.reward_var {
                let rv_trim = rv.trim();
                if !rv_trim.is_empty() {
                    match graph.variables.get(rv_trim) {
                        None => diagnostics.push(Diagnostic {
                            code: "UNDECLARED_VARIABLE".to_string(),
                            severity: Severity::Error,
                            message: format!(
                                "Puzzle rewardVar references undeclared variable '{rv_trim}'."
                            ),
                            node_ids: vec![node.id.clone()],
                            edge_ids: Vec::new(),
                        }),
                        Some(def) if def.initial.value_type() != ValueType::Bool => {
                            diagnostics.push(Diagnostic {
                                code: "VARIABLE_TYPE_MISMATCH".to_string(),
                                severity: Severity::Error,
                                message: format!(
                                    "Puzzle rewardVar '{rv_trim}' requires Bool variable, found {:?}.",
                                    def.initial.value_type()
                                ),
                                node_ids: vec![node.id.clone()],
                                edge_ids: Vec::new(),
                            })
                        }
                        _ => {}
                    }
                }
            }
        }
        for action in &node.on_enter_actions {
            validate_action(
                action,
                &graph.variables,
                Some(node.id.as_str()),
                None,
                &mut diagnostics,
            );
        }
        for layer in &node.layers {
            if let Some(cond) = &layer.visible_if {
                validate_condition(
                    cond,
                    &graph.variables,
                    Some(node.id.as_str()),
                    None,
                    &mut diagnostics,
                );
            }
        }
        for trigger in &node.viewport_triggers {
            if let Some(cond) = &trigger.condition {
                validate_condition(
                    cond,
                    &graph.variables,
                    Some(node.id.as_str()),
                    None,
                    &mut diagnostics,
                );
            }
            if let TriggerEffect::MutateState { actions } = &trigger.effect {
                for action in actions {
                    validate_action(
                        action,
                        &graph.variables,
                        Some(node.id.as_str()),
                        None,
                        &mut diagnostics,
                    );
                }
            }
        }
    }

    for (_, edge) in &valid_edges {
        if let Some(cond) = &edge.condition {
            validate_condition(
                cond,
                &graph.variables,
                Some(edge.from.as_str()),
                Some(edge.id.as_str()),
                &mut diagnostics,
            );
        }
        for action in &edge.actions {
            validate_action(
                action,
                &graph.variables,
                Some(edge.from.as_str()),
                Some(edge.id.as_str()),
                &mut diagnostics,
            );
        }
    }

    // 4. Entry node validation
    if graph.entry_node_id.trim().is_empty() || !node_map.contains_key(graph.entry_node_id.as_str())
    {
        diagnostics.push(Diagnostic {
            code: "MISSING_ENTRY_NODE".to_string(),
            severity: Severity::Error,
            message: format!(
                "Entry node '{}' does not exist in story graph.",
                graph.entry_node_id
            ),
            node_ids: if graph.entry_node_id.is_empty() {
                Vec::new()
            } else {
                vec![graph.entry_node_id.clone()]
            },
            edge_ids: Vec::new(),
        });
        return ValidationReport::from_parts(stats, diagnostics);
    }

    // Build adjacency lists on valid nodes/edges
    let mut adj: HashMap<&str, Vec<(usize, &StoryEdge)>> = HashMap::new();
    let mut rev_adj: HashMap<&str, Vec<&str>> = HashMap::new();
    for &(idx, edge) in &valid_edges {
        adj.entry(edge.from.as_str())
            .or_default()
            .push((idx, edge));
        rev_adj
            .entry(edge.to.as_str())
            .or_default()
            .push(edge.from.as_str());
    }

    // 5. Shadowed edge detection (per node, for Next and AutoCondition triggers)
    for (node_id, edges) in &adj {
        check_shadowed_edges(node_id, edges, EdgeKindFilter::Next, &mut diagnostics);
        check_shadowed_edges(
            node_id,
            edges,
            EdgeKindFilter::AutoCondition,
            &mut diagnostics,
        );
    }

    // 6. Forward BFS from entry_node_id
    let mut reachable: HashSet<&str> = HashSet::new();
    let mut queue = VecDeque::new();
    reachable.insert(graph.entry_node_id.as_str());
    queue.push_back(graph.entry_node_id.as_str());

    while let Some(curr) = queue.pop_front() {
        if let Some(edges) = adj.get(curr) {
            for &(_, edge) in edges {
                if reachable.insert(edge.to.as_str()) {
                    queue.push_back(edge.to.as_str());
                }
            }
        }
    }

    stats.reachable_nodes = reachable.len();

    for node in &graph.nodes {
        if !node.id.trim().is_empty() && !reachable.contains(node.id.as_str()) {
            diagnostics.push(Diagnostic {
                code: "UNREACHABLE_NODE".to_string(),
                severity: Severity::Warning,
                message: format!(
                    "Node '{}' ('{}') is unreachable from entry node '{}'.",
                    node.id, node.title, graph.entry_node_id
                ),
                node_ids: vec![node.id.clone()],
                edge_ids: Vec::new(),
            });
        }
    }

    // 7. Dead-ends, branch points, and reachable endings
    let mut reachable_endings: Vec<&str> = Vec::new();
    for node in &graph.nodes {
        if !reachable.contains(node.id.as_str()) {
            continue;
        }
        let out_edges = adj.get(node.id.as_str()).map(Vec::as_slice).unwrap_or(&[]);
        if node.kind == NodeKind::Ending {
            reachable_endings.push(node.id.as_str());
        } else if out_edges.is_empty() {
            diagnostics.push(Diagnostic {
                code: "DEAD_END_NODE".to_string(),
                severity: Severity::Error,
                message: format!(
                    "Non-ending node '{}' ('{}') has no outgoing edges (dead end).",
                    node.id, node.title
                ),
                node_ids: vec![node.id.clone()],
                edge_ids: Vec::new(),
            });
        }

        let has_choices = out_edges
            .iter()
            .any(|(_, e)| matches!(e.trigger, EdgeTrigger::Choice { .. }));
        if node.kind == NodeKind::Puzzle && !out_edges.is_empty() {
            let has_success = out_edges.iter().any(|(_, e)| {
                matches!(e.trigger, EdgeTrigger::PuzzleSuccess | EdgeTrigger::Next)
            });
            if !has_success {
                diagnostics.push(Diagnostic {
                    code: "PUZZLE_MISSING_SUCCESS_EDGE".to_string(),
                    severity: Severity::Warning,
                    message: format!(
                        "Puzzle node '{}' ('{}') has no PuzzleSuccess or Next transition.",
                        node.id, node.title
                    ),
                    node_ids: vec![node.id.clone()],
                    edge_ids: Vec::new(),
                });
            }
        }
        if node.kind == NodeKind::ChoiceHub
            || node.kind == NodeKind::Puzzle
            || out_edges.len() > 1
            || has_choices
        {
            stats.branch_points += 1;
        }
    }

    stats.ending_count = reachable_endings.len();
    if reachable_endings.is_empty() {
        diagnostics.push(Diagnostic {
            code: "NO_REACHABLE_ENDING".to_string(),
            severity: Severity::Error,
            message: "No Ending node is reachable from the entry node.".to_string(),
            node_ids: Vec::new(),
            edge_ids: Vec::new(),
        });
    }

    // 8. Reverse BFS (co-reachability from reachable endings)
    let mut can_reach_ending: HashSet<&str> = HashSet::new();
    let mut rev_queue = VecDeque::new();
    for &end_id in &reachable_endings {
        if can_reach_ending.insert(end_id) {
            rev_queue.push_back(end_id);
        }
    }
    while let Some(curr) = rev_queue.pop_front() {
        if let Some(preds) = rev_adj.get(curr) {
            for &prev in preds {
                if reachable.contains(prev) && can_reach_ending.insert(prev) {
                    rev_queue.push_back(prev);
                }
            }
        }
    }

    // 9. Tarjan SCC on reachable subgraph
    let mut reachable_list: Vec<&str> = graph
        .nodes
        .iter()
        .filter_map(|n| {
            let id = n.id.as_str();
            if reachable.contains(id) {
                Some(id)
            } else {
                None
            }
        })
        .collect();
    reachable_list.sort_unstable();
    reachable_list.dedup();

    let sccs = tarjan_scc(&reachable_list, &adj);
    for scc in sccs {
        let is_cycle = scc.len() > 1 || {
            let u = scc[0];
            adj.get(u)
                .map(|es| es.iter().any(|(_, e)| e.to.as_str() == u))
                .unwrap_or(false)
        };
        if !is_cycle {
            continue;
        }
        stats.cycle_count += 1;

        let scc_set: HashSet<&str> = scc.iter().copied().collect();
        let cycle_edge_ids: Vec<String> = valid_edges
            .iter()
            .filter_map(|(_, e)| {
                if scc_set.contains(e.from.as_str()) && scc_set.contains(e.to.as_str()) {
                    Some(e.id.clone())
                } else {
                    None
                }
            })
            .collect();
        let cycle_node_ids: Vec<String> = scc.iter().map(|s| (*s).to_string()).collect();

        let scc_can_escape_to_ending = scc.iter().any(|u| can_reach_ending.contains(u));
        if !scc_can_escape_to_ending {
            diagnostics.push(Diagnostic {
                code: "INFINITE_LOOP_TRAP".to_string(),
                severity: Severity::Error,
                message: format!(
                    "Cycle involving node(s) [{}] has no path to any Ending (infinite loop trap).",
                    cycle_node_ids.join(", ")
                ),
                node_ids: cycle_node_ids,
                edge_ids: cycle_edge_ids,
            });
            continue;
        }

        // Check for unconditional AutoCondition cycles inside this SCC
        if has_unconditional_auto_cycle(&scc, &adj) {
            diagnostics.push(Diagnostic {
                code: "UNCONDITIONAL_AUTO_CYCLE".to_string(),
                severity: Severity::Error,
                message: format!(
                    "Cycle involving node(s) [{}] contains an unconditional AutoCondition loop that never yields to the reader.",
                    cycle_node_ids.join(", ")
                ),
                node_ids: cycle_node_ids,
                edge_ids: cycle_edge_ids,
            });
        } else {
            diagnostics.push(Diagnostic {
                code: "REVISITABLE_CYCLE".to_string(),
                severity: Severity::Info,
                message: format!(
                    "Revisitable cycle detected across node(s) [{}] with a valid path to an Ending.",
                    cycle_node_ids.join(", ")
                ),
                node_ids: cycle_node_ids,
                edge_ids: cycle_edge_ids,
            });
        }
    }

    // 10. Detect declared/mutated variables that are never checked in any condition
    if !graph.variables.is_empty() {
        let mut checked_vars: HashSet<&str> = HashSet::new();
        for node in &graph.nodes {
            for layer in &node.layers {
                if let Some(cond) = &layer.visible_if {
                    collect_condition_vars(cond, &mut checked_vars);
                }
            }
            for trigger in &node.viewport_triggers {
                if let Some(cond) = &trigger.condition {
                    collect_condition_vars(cond, &mut checked_vars);
                }
            }
        }
        for (_, edge) in &valid_edges {
            if let Some(cond) = &edge.condition {
                collect_condition_vars(cond, &mut checked_vars);
            }
        }
        for var_name in graph.variables.keys() {
            if !checked_vars.contains(var_name.as_str()) {
                diagnostics.push(Diagnostic {
                    code: "UNUSED_VARIABLE".to_string(),
                    severity: Severity::Warning,
                    message: format!(
                        "Variable '{var_name}' is declared/set, but never checked in any condition."
                    ),
                    node_ids: Vec::new(),
                    edge_ids: Vec::new(),
                });
            }
        }
    }

    ValidationReport::from_parts(stats, diagnostics)
}

fn collect_condition_vars<'a>(cond: &'a Condition, out: &mut HashSet<&'a str>) {
    match cond {
        Condition::Compare { var, .. } => {
            out.insert(var.as_str());
        }
        Condition::And { conditions } | Condition::Or { conditions } => {
            for c in conditions {
                collect_condition_vars(c, out);
            }
        }
        Condition::Not { condition } => {
            collect_condition_vars(condition, out);
        }
    }
}

#[derive(Clone, Copy)]
enum EdgeKindFilter {
    Next,
    AutoCondition,
}

fn check_shadowed_edges(
    node_id: &str,
    edges: &[(usize, &StoryEdge)],
    kind: EdgeKindFilter,
    diagnostics: &mut Vec<Diagnostic>,
) {
    let mut matching: Vec<(usize, &StoryEdge)> = edges
        .iter()
        .copied()
        .filter(|(_, e)| match (kind, &e.trigger) {
            (EdgeKindFilter::Next, EdgeTrigger::Next) => true,
            (EdgeKindFilter::AutoCondition, EdgeTrigger::AutoCondition) => true,
            _ => false,
        })
        .collect();

    if matching.len() < 2 {
        return;
    }

    // Higher priority wins; ties broken by declaration order
    matching.sort_by(|(idx_a, a), (idx_b, b)| {
        b.priority.cmp(&a.priority).then_with(|| idx_a.cmp(idx_b))
    });

    let mut unconditional_blocker: Option<&StoryEdge> = None;
    for (_, edge) in matching {
        if let Some(blocker) = unconditional_blocker {
            diagnostics.push(Diagnostic {
                code: "SHADOWED_EDGE".to_string(),
                severity: Severity::Warning,
                message: format!(
                    "Edge '{}' from '{}' is shadowed by higher/equal-priority unconditional edge '{}'.",
                    edge.id, node_id, blocker.id
                ),
                node_ids: vec![node_id.to_string()],
                edge_ids: vec![blocker.id.clone(), edge.id.clone()],
            });
        } else if edge.condition.is_none() {
            unconditional_blocker = Some(edge);
        }
    }
}

fn validate_condition(
    cond: &Condition,
    variables: &BTreeMap<String, VariableDef>,
    node_id: Option<&str>,
    edge_id: Option<&str>,
    diagnostics: &mut Vec<Diagnostic>,
) {
    match cond {
        Condition::Compare { var, op, value } => {
            let Some(def) = variables.get(var.as_str()) else {
                diagnostics.push(Diagnostic {
                    code: "UNDECLARED_VARIABLE".to_string(),
                    severity: Severity::Error,
                    message: format!("Condition references undeclared variable '{var}'."),
                    node_ids: node_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                    edge_ids: edge_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                });
                return;
            };
            let expected = def.initial.value_type();
            let actual = value.value_type();
            if expected != actual {
                diagnostics.push(Diagnostic {
                    code: "VARIABLE_TYPE_MISMATCH".to_string(),
                    severity: Severity::Error,
                    message: format!(
                        "Condition on '{var}' expects {expected:?} value, got {actual:?}."
                    ),
                    node_ids: node_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                    edge_ids: edge_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                });
                return;
            }
            let ordering_op = matches!(
                op,
                crate::schema::CompareOp::Gt
                    | crate::schema::CompareOp::Gte
                    | crate::schema::CompareOp::Lt
                    | crate::schema::CompareOp::Lte
            );
            if ordering_op && expected != ValueType::Int {
                diagnostics.push(Diagnostic {
                    code: "VARIABLE_TYPE_MISMATCH".to_string(),
                    severity: Severity::Error,
                    message: format!(
                        "Ordering operator '{op:?}' on variable '{var}' requires Int type, found {expected:?}."
                    ),
                    node_ids: node_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                    edge_ids: edge_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                });
            }
        }
        Condition::And { conditions } | Condition::Or { conditions } => {
            if conditions.is_empty() {
                diagnostics.push(Diagnostic {
                    code: "EMPTY_CONDITION_GROUP".to_string(),
                    severity: Severity::Error,
                    message: "And/Or condition group must contain at least one condition."
                        .to_string(),
                    node_ids: node_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                    edge_ids: edge_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                });
                return;
            }
            for c in conditions {
                validate_condition(c, variables, node_id, edge_id, diagnostics);
            }
        }
        Condition::Not { condition } => {
            validate_condition(condition, variables, node_id, edge_id, diagnostics);
        }
    }
}

fn validate_action(
    action: &StateAction,
    variables: &BTreeMap<String, VariableDef>,
    node_id: Option<&str>,
    edge_id: Option<&str>,
    diagnostics: &mut Vec<Diagnostic>,
) {
    let var_name = match action {
        StateAction::Set { var, .. }
        | StateAction::Add { var, .. }
        | StateAction::Sub { var, .. }
        | StateAction::Toggle { var } => var.as_str(),
    };

    let Some(def) = variables.get(var_name) else {
        diagnostics.push(Diagnostic {
            code: "UNDECLARED_VARIABLE".to_string(),
            severity: Severity::Error,
            message: format!("StateAction references undeclared variable '{var_name}'."),
            node_ids: node_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
            edge_ids: edge_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
        });
        return;
    };

    let expected = def.initial.value_type();
    match action {
        StateAction::Set { value, .. } => {
            let actual = value.value_type();
            if expected != actual {
                diagnostics.push(Diagnostic {
                    code: "VARIABLE_TYPE_MISMATCH".to_string(),
                    severity: Severity::Error,
                    message: format!(
                        "Set action on '{var_name}' expects {expected:?}, got {actual:?}."
                    ),
                    node_ids: node_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                    edge_ids: edge_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                });
            }
        }
        StateAction::Add { .. } | StateAction::Sub { .. } => {
            if expected != ValueType::Int {
                diagnostics.push(Diagnostic {
                    code: "VARIABLE_TYPE_MISMATCH".to_string(),
                    severity: Severity::Error,
                    message: format!(
                        "Arithmetic action on '{var_name}' requires Int variable, found {expected:?}."
                    ),
                    node_ids: node_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                    edge_ids: edge_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                });
            }
        }
        StateAction::Toggle { .. } => {
            if expected != ValueType::Bool {
                diagnostics.push(Diagnostic {
                    code: "VARIABLE_TYPE_MISMATCH".to_string(),
                    severity: Severity::Error,
                    message: format!(
                        "Toggle action on '{var_name}' requires Bool variable, found {expected:?}."
                    ),
                    node_ids: node_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                    edge_ids: edge_id.map(|s| vec![s.to_string()]).unwrap_or_default(),
                });
            }
        }
    }
}

fn has_unconditional_auto_cycle<'a>(
    scc: &[&'a str],
    adj: &HashMap<&'a str, Vec<(usize, &'a StoryEdge)>>,
) -> bool {
    let scc_set: HashSet<&str> = scc.iter().copied().collect();
    let mut auto_adj: HashMap<&'a str, Vec<(usize, &'a StoryEdge)>> = HashMap::new();
    for &u in scc {
        if let Some(edges) = adj.get(u) {
            let auto_edges: Vec<(usize, &'a StoryEdge)> = edges
                .iter()
                .copied()
                .filter(|(_, e)| {
                    scc_set.contains(e.to.as_str())
                        && matches!(e.trigger, EdgeTrigger::AutoCondition)
                        && e.condition.is_none()
                })
                .collect();
            if !auto_edges.is_empty() {
                auto_adj.insert(u, auto_edges);
            }
        }
    }

    let sub_sccs = tarjan_scc(scc, &auto_adj);
    sub_sccs.into_iter().any(|sub| {
        sub.len() > 1 || {
            let u = sub[0];
            auto_adj
                .get(u)
                .map(|es| es.iter().any(|(_, e)| e.to.as_str() == u))
                .unwrap_or(false)
        }
    })
}

fn tarjan_scc<'a>(
    nodes: &[&'a str],
    adj: &HashMap<&'a str, Vec<(usize, &'a StoryEdge)>>,
) -> Vec<Vec<&'a str>> {
    struct TarjanState<'a> {
        index: usize,
        indices: HashMap<&'a str, usize>,
        lowlink: HashMap<&'a str, usize>,
        on_stack: HashSet<&'a str>,
        stack: Vec<&'a str>,
        sccs: Vec<Vec<&'a str>>,
    }

    fn strong_connect<'a>(
        v: &'a str,
        node_filter: &HashSet<&'a str>,
        adj: &HashMap<&'a str, Vec<(usize, &'a StoryEdge)>>,
        state: &mut TarjanState<'a>,
    ) {
        let v_idx = state.index;
        state.indices.insert(v, v_idx);
        state.lowlink.insert(v, v_idx);
        state.index += 1;
        state.stack.push(v);
        state.on_stack.insert(v);

        if let Some(edges) = adj.get(v) {
            for &(_, edge) in edges {
                let w = edge.to.as_str();
                if !node_filter.contains(w) {
                    continue;
                }
                if !state.indices.contains_key(w) {
                    strong_connect(w, node_filter, adj, state);
                    let w_low = state.lowlink[w];
                    let v_low = state.lowlink[v];
                    if w_low < v_low {
                        state.lowlink.insert(v, w_low);
                    }
                } else if state.on_stack.contains(w) {
                    let w_idx = state.indices[w];
                    let v_low = state.lowlink[v];
                    if w_idx < v_low {
                        state.lowlink.insert(v, w_idx);
                    }
                }
            }
        }

        if state.lowlink[v] == state.indices[v] {
            let mut component = Vec::new();
            while let Some(w) = state.stack.pop() {
                state.on_stack.remove(w);
                component.push(w);
                if w == v {
                    break;
                }
            }
            state.sccs.push(component);
        }
    }

    let node_filter: HashSet<&str> = nodes.iter().copied().collect();
    let mut state = TarjanState {
        index: 0,
        indices: HashMap::with_capacity(nodes.len()),
        lowlink: HashMap::with_capacity(nodes.len()),
        on_stack: HashSet::with_capacity(nodes.len()),
        stack: Vec::with_capacity(nodes.len()),
        sccs: Vec::new(),
    };

    for &node in nodes {
        if !state.indices.contains_key(node) {
            strong_connect(node, &node_filter, adj, &mut state);
        }
    }

    state.sccs
}
