import { expect, test } from "vitest";
import { changedDefaults, resolveDefaults } from "../shared/defaults";
import type { Organization } from "../shared/model";
import { move } from "../shared/tree";

const org: Organization = {
  root: {},
  folders: {
    team: { name: "Team", defaults: { provider: "p", model: "first", prompt: "Team rules" } },
    area: { name: "Area", parent: "f:team", defaults: { profile: "review", template: "standards", prompt: "Area rules" } },
    other: { name: "Other", defaults: { provider: "q" } },
  },
  projects: {
    app: { parent: "f:area", defaults: { model: "final", prompt: "App rules" } },
    local: { parent: "f:area", defaults: { inherit: false, provider: "local" } },
  },
  profiles: { review: { name: "Review", model: "second", reasoning: "high", prompt: "Review rules" } },
  templates: { standards: { name: "Style", prompt: "Style rules" } },
};

test("the nearest setting wins per field and the preview identifies all contributors", () => {
  expect(resolveDefaults(org, "p:app")).toEqual({
    provider: "p",
    model: "final",
    reasoning: "high",
    prompt: "Team rules\n\nReview rules\n\nStyle rules\n\nArea rules\n\nApp rules",
    sources: {
      prompt: [
        { item: "f:team" },
        { item: "f:area", profile: "review" },
        { item: "f:area", template: "standards" },
        { item: "f:area" },
        { item: "p:app" },
      ],
      provider: { item: "f:team" },
      model: { item: "p:app" },
      reasoning: { item: "f:area", profile: "review" },
    },
  });
  expect(resolveDefaults(org, "f:area").model).toBe("second");
});

test("a project passes defaults to its subtree and a move warns for descendants that inherit changes", () => {
  const projects = ["app", "local", "new"].map((id) => ({ id, name: id }));
  const nested = move(org, projects, ["p:new", "p:local"], "p:app");
  expect(resolveDefaults(nested, "p:new").sources.model).toEqual({ item: "p:app" });
  expect(resolveDefaults(nested, "p:new").prompt).toBe(resolveDefaults(org, "p:app").prompt);
  const moved = move(nested, projects, "p:app", "f:other");
  expect(changedDefaults(nested, moved).sort()).toEqual(["p:app", "p:new"]);
  expect(resolveDefaults(moved, "p:local").provider).toBe("local");
});

test("opt-out at a folder or project cuts off higher defaults but keeps local choices", () => {
  expect(resolveDefaults(org, "p:local")).toEqual({
    provider: "local",
    prompt: "",
    sources: { provider: { item: "p:local" }, prompt: [] },
  });
  const isolated = {
    ...org,
    folders: {
      ...org.folders,
      area: { name: "Area", parent: "f:team", defaults: { inherit: false, profile: "review", reasoning: "low" } },
    },
  };
  const resolved = resolveDefaults(isolated, "p:app");
  expect(resolved.provider).toBeUndefined();
  expect(resolved.reasoning).toBe("low");
  expect(resolved.sources.reasoning).toEqual({ item: "f:area" });
  expect(resolved.prompt).toBe("Review rules\n\nApp rules");
});

test("move warnings include affected descendants and unconfigured projects, and skip unchanged effective values", () => {
  const projects = [
    { id: "app", name: "App" },
    { id: "local", name: "Local" },
    { id: "new", name: "New" },
  ];
  const moved = move(org, projects, "f:area", "f:other");
  expect(changedDefaults(org, moved).sort()).toEqual(["f:area", "p:app"]);
  expect(changedDefaults(org, move(org, projects, "p:new", "f:team"))).toEqual(["p:new"]);
  const duplicate = {
    ...org,
    folders: { ...org.folders, copy: { name: "Copy", defaults: { provider: "p", model: "first", prompt: "Team rules" } } },
  };
  expect(changedDefaults(duplicate, move(duplicate, projects, "f:area", "f:copy"))).toEqual([]);
});
