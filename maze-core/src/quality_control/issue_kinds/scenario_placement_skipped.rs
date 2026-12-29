use crate::quality_control::issue::{
    IssueKind, IssueKindConst, IssueMerge, IssueMeta, IssueRequirement, SCENARIO_PLACEMENT_SKIPPED,
};
use crate::scenario_placement::PlacedKind;

/// Carried by `SCENARIO_PLACEMENT_SKIPPED` (see that const's doc comment): the scenario components
/// the scenario stage had to skip, all in one issue. Not produced by any `Check<T, I>`, so it is
/// always built via `IssueMeta::new()` (no source check).
#[derive(Debug, Clone, PartialEq)]
pub struct ScenarioPlacementSkippedIssue {
    meta: IssueMeta,
    /// Each skipped component once, as its kind and its index within that kind, in input order.
    pub components: Vec<(PlacedKind, usize)>,
}

impl ScenarioPlacementSkippedIssue {
    pub fn new(components: impl IntoIterator<Item = (PlacedKind, usize)>) -> Self {
        let mut unique: Vec<(PlacedKind, usize)> = Vec::new();
        for component in components {
            if !unique.contains(&component) {
                unique.push(component);
            }
        }
        Self {
            meta: IssueMeta::new(),
            components: unique,
        }
    }
}

impl IssueKindConst for ScenarioPlacementSkippedIssue {
    const KIND: IssueKind = SCENARIO_PLACEMENT_SKIPPED;
}

impl IssueRequirement for ScenarioPlacementSkippedIssue {
    type Requirement = ();
}

crate::impl_issue!(ScenarioPlacementSkippedIssue);

impl IssueMerge for ScenarioPlacementSkippedIssue {
    /// Never merged in practice: the engine pushes one issue for all skipped components, outside any `Rule`.
    fn merge(&mut self, other: Self) {
        for component in other.components {
            if !self.components.contains(&component) {
                self.components.push(component);
            }
        }
        self.meta.merge_from(other.meta);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_and_merge_keep_each_component_once() {
        let mut issue = ScenarioPlacementSkippedIssue::new([
            (PlacedKind::NodeEvent, 0),
            (PlacedKind::NodeEvent, 0),
            (PlacedKind::Finish, 0),
        ]);
        assert_eq!(issue.components.len(), 2);
        issue.merge(ScenarioPlacementSkippedIssue::new([
            (PlacedKind::Finish, 0),
            (PlacedKind::PassageEvent, 1),
        ]));
        assert_eq!(
            issue.components,
            vec![
                (PlacedKind::NodeEvent, 0),
                (PlacedKind::Finish, 0),
                (PlacedKind::PassageEvent, 1)
            ]
        );
    }
}
