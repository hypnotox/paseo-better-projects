import { expect, test, vi } from "vitest";
import { dropTarget } from "../client/drag";

// Vitest runs outside Paseo. Hit testing uses only the measured row rectangles.
vi.mock("react-native", () => ({}));

const rows = [
  { id: "p:first", x: 10, y: 180, width: 220, height: 40 },
  { id: "f:folder", x: 10, y: 224, width: 220, height: 48 },
  { id: "p:nested", x: 30, y: 276, width: 200, height: 32 },
];

test("a folder has a middle drop zone and insertion positions along its edges", () => {
  expect(dropTarget(rows, "p:first", 90, 227)).toEqual({ target: "f:folder", placement: "before" });
  expect(dropTarget(rows, "p:first", 90, 248)).toEqual({ target: "f:folder", placement: "inside" });
  expect(dropTarget(rows, "p:first", 90, 268)).toEqual({ target: "f:folder", placement: "after" });
});

test("project centers accept children, with edges and gaps for insertion even on indented rows", () => {
  expect(dropTarget(rows, "p:first", 22, 280)).toEqual({ target: "p:nested", placement: "before" });
  expect(dropTarget(rows, "p:first", 42, 292)).toEqual({ target: "p:nested", placement: "inside" });
  expect(dropTarget(rows, "p:first", 42, 305)).toEqual({ target: "p:nested", placement: "after" });
  expect(dropTarget(rows, "p:nested", 42, 221)).toEqual({ target: "p:first", placement: "after" });
});

test("dropping on the source, outside the tree, or before measurement cancels", () => {
  expect(dropTarget(rows, "p:first", 50, 200)).toBeNull();
  expect(dropTarget(rows, "p:first", 500, 236)).toBeNull();
  expect(dropTarget(rows, "p:first", 50, 390)).toBeNull();
  expect(dropTarget([], "p:first", 50, 200)).toBeNull();
});
