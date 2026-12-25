import { expect, test } from "vitest";
import { organizationSettings } from "../shared/model";

test("a fresh host starts empty and has no implicit project settings", () => {
  expect(organizationSettings.schema.parse({})).toEqual({ projects: {}, folders: {}, root: {}, profiles: {}, templates: {} });
});
test("legacy project prefix flags are stripped cleanly when loading v1 settings", () => {
  expect(organizationSettings.schema.parse({ projects: { web: { key: "PBP", prefix: true } } }).projects.web).toEqual({ key: "PBP" });
});
test("invalid parent cycles and dangling references cannot enter saved trees", () => {
  for (const folders of [{ a: { name: "A", parent: "f:b" }, b: { name: "B", parent: "f:a" } }, { a: { name: "A", parent: "f:x" } }])
    expect(organizationSettings.schema.safeParse({ folders }).success).toBe(false);
});

test("projects and folders share one validated tree, including their child ordering", () => {
  const tree = { projects: { app: { sort: "manual", order: ["f:docs"] } }, folders: { docs: { name: "Docs", parent: "p:app" } } };
  expect(organizationSettings.schema.parse(tree)).toMatchObject(tree);
  for (const projects of [
    { app: { parent: "p:app" } },
    { app: { parent: "p:missing" } },
    { app: { parent: "p:web" }, web: { parent: "p:app" } },
    { app: { parent: "f:docs" } },
  ])
    expect(organizationSettings.schema.safeParse({ ...tree, projects }).success).toBe(false);
});
