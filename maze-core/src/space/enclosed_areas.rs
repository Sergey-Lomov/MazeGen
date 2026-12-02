//! Maze areas: the parts of a floor enclosed by gluings (GitHub issue #1100, `Specs/composition.md`).
//! A floor is always an area itself; these are the parts of it that can be cut out and moved around,
//! such as the faces of a box laid out one cell apart.

use super::{Field, Tessellation};
use std::collections::HashSet;

/// One part of the field enclosed by gluings. `index` is the position of the part among all the
/// connected parts of the field, ordered by their smallest cell, so it keeps naming the same part
/// while the parts keep their smallest cells (the same rule as the automatic zones' regions).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EnclosedArea<C> {
    pub index: usize,
    /// The part's cells, in order.
    pub cells: Vec<C>,
}

/// The parts of `field` enclosed by gluings: connected components of its cells over ordinary
/// tessellation neighbours (a fold does not connect them) in which every face without an in-field
/// neighbour is glued by an active fold to a cell of the field. A part with a free face (the rim of
/// the field, a cell next to nothing) is not enclosed, so isolated islands never count. A part that is
/// the whole field is not listed: the floor is that area already. Creases are not considered.
pub fn enclosed_areas<T: Tessellation>(field: &Field<T>) -> Vec<EnclosedArea<T::CellId>> {
    let tessellation = field.tessellation();
    let mut cells: Vec<T::CellId> = field.all_cells().collect();
    cells.sort();
    let in_field_neighbor = |cell: T::CellId, face: T::Face| {
        tessellation
            .neighbor(cell, face)
            .map(|(other, _)| other)
            .filter(|&other| field.contains(other))
    };
    let mut seen: HashSet<T::CellId> = HashSet::with_capacity(cells.len());
    let mut areas = Vec::new();
    let mut index = 0;
    for &start in &cells {
        if !seen.insert(start) {
            continue;
        }
        let mut part = vec![start];
        let mut next = 0;
        while next < part.len() {
            let cell = part[next];
            next += 1;
            for &face in tessellation.faces_of(cell) {
                if let Some(other) = in_field_neighbor(cell, face)
                    && seen.insert(other)
                {
                    part.push(other);
                }
            }
        }
        let enclosed = part.iter().all(|&cell| {
            tessellation.faces_of(cell).iter().all(|&face| {
                in_field_neighbor(cell, face).is_some()
                    || field
                        .neighbor_via(cell, face)
                        .is_some_and(|crossing| field.contains(crossing.cell))
            })
        });
        if enclosed && part.len() < cells.len() {
            part.sort();
            areas.push(EnclosedArea {
                index,
                cells: part,
            });
        }
        index += 1;
    }
    areas
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ids::IdGenerator;
    use crate::space::{
        Fold, FoldEnd, FoldGroup, FoldGroupId, FoldId, SquarePoint, SquareTessellation,
        TessellationFingerprint, Topology,
    };
    use std::sync::Arc;

    fn fp() -> TessellationFingerprint {
        TessellationFingerprint::new("square{}")
    }

    fn field(cells: &[SquarePoint]) -> Field<SquareTessellation> {
        Field::new(
            Arc::new(SquareTessellation),
            cells.iter().copied(),
            &mut IdGenerator::new(),
        )
        .unwrap()
    }

    fn glued(
        mut field: Field<SquareTessellation>,
        folds: Vec<Fold<SquarePoint>>,
    ) -> Field<SquareTessellation> {
        let ids: Vec<FoldId> = (0..folds.len()).map(FoldId).collect();
        let group = FoldGroup {
            id: FoldGroupId(0),
            folds: ids,
        };
        field
            .set_topology(Topology::new(fp(), folds, vec![group]), &fp())
            .unwrap();
        field
    }

    fn p(x: i32, y: i32) -> SquarePoint {
        SquarePoint { x, y }
    }

    /// Five single cells far apart, every pair glued once (each cell's four faces go to the four
    /// others), and a sixth isolated cell with no glue.
    fn five_glued_and_an_island() -> Field<SquareTessellation> {
        let cells: Vec<SquarePoint> = (0..6).map(|i| p(i * 3, 0)).collect();
        let face_toward = |from: i32, to: i32| (if to < from { to } else { to - 1 }) as usize;
        let mut folds = Vec::new();
        for a in 0..5 {
            for b in (a + 1)..5 {
                folds.push(Fold {
                    a: FoldEnd {
                        cell: cells[a as usize],
                        face_idx: face_toward(a, b),
                    },
                    b: FoldEnd {
                        cell: cells[b as usize],
                        face_idx: face_toward(b, a),
                    },
                    twist: false,
                    group: FoldGroupId(0),
                });
            }
        }
        glued(field(&cells), folds)
    }

    #[test]
    fn parts_closed_by_gluings_are_areas_and_an_isolated_island_is_not() {
        let areas = enclosed_areas(&five_glued_and_an_island());
        assert_eq!(
            areas.iter().map(|a| a.index).collect::<Vec<_>>(),
            vec![0, 1, 2, 3, 4]
        );
        assert_eq!(areas[2].cells, vec![p(6, 0)]);
    }

    #[test]
    fn a_field_without_gluings_has_no_areas() {
        let cells = [p(0, 0), p(1, 0), p(5, 5)];
        assert!(enclosed_areas(&field(&cells)).is_empty());
    }

    #[test]
    fn a_part_with_a_free_face_is_not_enclosed_and_the_whole_field_is_not_listed() {
        // One 3x3 block, east and west glued: the top and bottom faces stay free.
        let cells: Vec<SquarePoint> = (0..3)
            .flat_map(|y| (0..3).map(move |x| p(x, y)))
            .collect();
        let folds = (0..3)
            .map(|y| Fold {
                a: FoldEnd {
                    cell: p(2, y),
                    face_idx: 0,
                },
                b: FoldEnd {
                    cell: p(0, y),
                    face_idx: 2,
                },
                twist: false,
                group: FoldGroupId(0),
            })
            .collect();
        assert!(enclosed_areas(&glued(field(&cells), folds)).is_empty());
    }
}
