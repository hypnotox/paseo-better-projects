import { expect, test } from "vitest";
import { needsInput } from "../client/attention";
import { buildLibrary, visibleItems } from "../client/library";
import { organizationSettings } from "../shared/model";

const project = {
  hostId: "one",
  ref: { kind: "project" as const, id: "1", hostId: "one", key: "one:1" },
  displayName: "Atlas",
  rootPath: "/atlas",
  kind: "git" as const,
  iconRevision: null,
};
const ws = {
  hostId: "one",
  id: "w",
  projectId: "1",
  indicator: "running" as const,
  pinnedAt: null,
  lastPromptAt: null,
  createdAt: null,
  background: false,
};
const agent = {
  id: "agent",
  hostId: "one",
  workspaceId: "w",
  status: "running" as const,
  attentionReason: "permission" as const,
  requiresAttention: true,
  background: false,
  lastActivityAt: "2026-01-02T00:00:00Z",
};
const org = organizationSettings.schema.parse({
  folders: { dev: { name: "Development" } },
  projects: { "1": { key: "AX", hidden: true, parent: "f:dev", favorite: true } },
});
test("hidden favorites stay searchable and out of sidebar activity, including their parent", () => {
  const lib = buildLibrary("one", org, [project], [ws], [agent]);
  expect(visibleItems(lib, "f:dev", true)).toEqual([]);
  expect(visibleItems(lib, "f:dev", false)).toEqual(["p:1"]);
  expect(lib.search("ax")?.items.has("f:dev")).toBe(true);
  expect(lib.activity("f:dev", true).running).toBe(0);
  expect(lib.activity("f:dev", false).waiting).toBe(1);
  expect(needsInput(agent)).toBe(true);
  expect(needsInput({ ...agent, attentionReason: "finished" })).toBe(false);
});
test("stable IDs from another host or background helpers cannot inflate counts", () => {
  const lib = buildLibrary("one", org, [project], [ws], [agent, { ...agent, hostId: "two" }, { ...agent, background: true }]);
  expect(lib.activity("p:1", false).waiting).toBe(1);
  expect(lib.projects[0]?.recent).toBe(Date.parse(agent.lastActivityAt));
  expect(buildLibrary("two", org, [project], [ws], [agent]).projects).toHaveLength(0);
});

test("collapsed folders count a workspace once until its waiting agents are known", () => {
  const pending = { ...ws, indicator: "needs_input" as const };
  const folder = (agents: (typeof agent)[]) => buildLibrary("one", org, [project], [pending, pending], agents).activity("f:dev", false);
  expect(folder([]).waiting).toBe(1);
  expect(folder([agent, agent, { ...agent, id: "another" }]).waiting).toBe(2);
});

test("search counts visible project matches, including projects in matching folders", () => {
  const other = { ...project, displayName: "Elsewhere", ref: { ...project.ref, id: "2" }, rootPath: "/other" };
  const lib = buildLibrary("one", org, [project, other], [], []);
  expect(lib.search("dev")?.count).toBe(1);
  expect(lib.search("AX")?.items).toEqual(new Set(["f:dev", "p:1"]));
  expect(lib.search("other")?.items).toEqual(new Set(["p:2"]));
  expect(lib.search("missing")?.count).toBe(0);
  expect(lib.search("")).toBeNull();
});

test("AWF filtering intersects search and keeps only ancestors of confirmed adopters", () => {
  const other = { ...project, displayName: "Elsewhere", ref: { ...project.ref, id: "2" }, rootPath: "/other" };
  const versions = new Map([
    ["1", "0.70.0"],
    ["2", null],
  ]);
  const lib = buildLibrary("one", org, [project, other], [], [], versions);
  const matches = { items: new Set(["f:dev", "p:1"]), count: 1 };
  expect(lib.search("", true)).toEqual(matches);
  expect(lib.search("dev", true)).toEqual(matches);
  expect(lib.search("AX", true)).toEqual(matches);
  expect(lib.search("other", true)?.count).toBe(0);
  expect(lib.search("other")?.count).toBe(1);
  const noVersions = buildLibrary("one", org, [project], [], []);
  expect(noVersions.search("dev", true)?.items.size).toBe(0);
});
