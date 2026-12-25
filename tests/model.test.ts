import { expect, test } from "vitest";
import { organizationSettings, workspaceName } from "../shared/model";

test("a fresh host starts empty and has no implicit project settings", () => {
  expect(organizationSettings.schema.parse({})).toEqual({ projects: {}, folders: {}, root: {}, profiles: {}, templates: {} });
});
test("the project key is optional and displays once without mutating names", () => {
  const project = { key: "PBP", prefix: true };
  expect(workspaceName("Design", project)).toBe("PBP - Design");
  expect(workspaceName("PBP - Design", project)).toBe("PBP - Design");
  expect(workspaceName("Design", { key: "PBP" })).toBe("Design");
  expect(workspaceName("Design", { prefix: true, key: "  " })).toBe("Design");
});
test("invalid parent cycles and dangling references cannot enter saved trees", () => {
  for (const folders of [{ a: { name: "A", parent: "f:b" }, b: { name: "B", parent: "f:a" } }, { a: { name: "A", parent: "f:x" } }])
    expect(organizationSettings.schema.safeParse({ folders }).success).toBe(false);
});
