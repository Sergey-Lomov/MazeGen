import { describe, it, expect } from "vitest";
import { POLYHEDRON_SHAPES, isSwitchedShape, tessellationConfigOf, type PolyhedronShapeName } from "../fieldConfig";
import { polyhedronFaceCount, polyhedronNetMax } from "../domain/fieldOps";
import { configCellCount } from "../components/features/FieldSetupFeature";
import { fieldOf } from "./fieldConfigFixtures";

const tri = tessellationConfigOf("tri");
const NETS: Record<PolyhedronShapeName, number> = { tetrahedron: 2, octahedron: 2, icosahedron: 1 };
const FACES: Record<PolyhedronShapeName, number> = { tetrahedron: 4, octahedron: 8, icosahedron: 20 };

describe("switched field shapes", () => {
  it("recognises the box and the polyhedra, not the plain shapes", () => {
    expect(isSwitchedShape({ shape: "box", width: 1, height: 1, depth: 1, net: 0, mode: 0 })).toBe(true);
    expect(isSwitchedShape({ shape: "icosahedron", side: 1, net: 0, mode: 0 })).toBe(true);
    expect(isSwitchedShape({ shape: "triangle", side: 3 })).toBe(false);
    expect(isSwitchedShape({ shape: "custom", points: [] })).toBe(false);
  });

  it.each(POLYHEDRON_SHAPES)("core publishes the net and face counts of a %s", (shape) => {
    expect(polyhedronNetMax(tri, shape)).toBe(NETS[shape] - 1);
    expect(polyhedronFaceCount(tri, shape)).toBe(FACES[shape]);
  });

  it.each(POLYHEDRON_SHAPES)("a %s has its faces of side² cells", (shape) => {
    const field = fieldOf("tri", { shape, side: 3, net: 0, mode: 0 });
    expect(configCellCount(field)).toBe(FACES[shape] * 9);
  });
});
