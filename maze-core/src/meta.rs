use crate::conditions::MazeConditions;
use crate::ids::NodeId;

#[derive(Clone)]
pub struct MazeMeta {
    pub start: Option<NodeId>,
    pub finish: Option<NodeId>,
    /// Variables, node visit effects and passage conditions (GitHub issue #1156,
    /// `Specs/maze-meta.md`). Empty unless `build_maze` was given some.
    pub conditions: MazeConditions,
}

impl MazeMeta {
    pub fn empty() -> Self {
        Self {
            start: None,
            finish: None,
            conditions: MazeConditions::default(),
        }
    }
}
