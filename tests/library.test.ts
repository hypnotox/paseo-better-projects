import { expect, test } from "vitest";
import { needsInput } from "../client/attention";
import { buildLibrary, visibleItems, workspaceRows } from "../client/library";
import { organizationSettings } from "../shared/model";
import { move, setSort } from "../shared/tree";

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

test("nested matches keep project ancestors without counting them, even across AWF filters", () => {
  const child = { ...project, displayName: "Maps", ref: { ...project.ref, id: "2" }, rootPath: "/maps" };
  const nested = organizationSettings.schema.parse({ projects: { "1": {}, "2": { parent: "p:1", key: "MAP" } } });
  const lib = buildLibrary("one", nested, [child, project], [ws, { ...ws, id: "w2", projectId: "2" }], [agent], new Map([["2", "1.0"]]));
  const matches = { items: new Set(["p:1", "p:2"]), count: 1 };
  expect(lib.search("MAP")).toEqual(matches);
  expect(lib.search("", true)).toEqual(matches);
  expect(lib.search("Atlas", true)).toEqual(matches);
  expect(lib.activity("p:1", false)).toMatchObject({ running: 1, waiting: 1, count: 2 });
  expect(lib.activity("p:2", false)).toMatchObject({ running: 1, waiting: 0, count: 1 });
});

test("hidden and missing parents don't strand visible children or change their stored parent", () => {
  const child = { ...project, displayName: "Child", ref: { ...project.ref, id: "2" } };
  const nested = organizationSettings.schema.parse({ folders: org.folders, projects: { ...org.projects, "2": { parent: "p:1" } } });
  const other = { ...project, displayName: "Other", ref: { ...project.ref, id: "new" } };
  for (const registered of [[project, child], [child]]) {
    const lib = buildLibrary("one", nested, [...registered, other], [ws, { ...ws, id: "w2", projectId: "2" }], [agent]);
    expect(visibleItems(lib, "f:dev", true)).toEqual(["p:2"]);
    expect(visibleItems(lib, "f:dev", false)).toEqual(registered.length === 2 ? ["p:1"] : ["p:2"]);
    expect(lib.activity("f:dev", true)).toMatchObject({ count: 1, waiting: 0 });
    expect(lib.search("child")?.count).toBe(1);
    expect(lib.org.projects["2"]?.parent).toBe("p:1");
    expect(lib.canDrop("f:dev", "p:2", "inside", true)).toBe(false);
    expect(lib.canDrop("p:new", "p:2", "before", true)).toBe(false);
    expect(lib.canDrop("p:new", "p:2", "before", false)).toBe(registered.length === 2);
  }
});

test("New workspace keeps folder order, promotes visible children and skips empty groups", () => {
  const nested = organizationSettings.schema.parse({
    folders: { dev: { name: "Development", sort: "manual", order: ["p:3", "p:1"] }, empty: { name: "Empty" } },
    projects: { ...org.projects, "2": { parent: "p:1", key: "GIS" }, "3": { parent: "f:dev" } },
  });
  const child = { ...project, displayName: "Maps", ref: { ...project.ref, id: "2" } };
  const other = { ...project, displayName: "Zenith", ref: { ...project.ref, id: "3" } };
  const lib = buildLibrary("one", nested, [project, child, other], [], []);
  expect(workspaceRows(lib, "")).toEqual([
    { item: "f:dev", depth: 0 },
    { item: "p:3", depth: 1 },
    { item: "p:2", depth: 1 },
  ]);
  expect(workspaceRows(lib, "gis").map((row) => row.item)).toEqual(["f:dev", "p:2"]);
  expect(workspaceRows(lib, "missing")).toEqual([]);
});

test("Move to offers registered projects with no settings, omitting the selected subtree", () => {
  const child = { ...project, displayName: "Child", ref: { ...project.ref, id: "2" } };
  const other = { ...project, displayName: "Other", ref: { ...project.ref, id: "3" } };
  const nested = organizationSettings.schema.parse({ folders: org.folders, projects: { ...org.projects, "2": { parent: "p:1" } } });
  const lib = buildLibrary("one", nested, [project, child, other], [], []);
  expect(lib.destinations(["p:1"])).toEqual(["", "f:dev", "p:3"]);
  expect(lib.destinations(["p:3"])).toEqual(["", "f:dev", "p:1", "p:2"]);
  expect(lib.path("p:2")).toBe("Development / Atlas / Child");
});

test("Move to distinguishes same-named sibling projects by their registered path", () => {
  const other = { ...project, rootPath: "/other/atlas", ref: { ...project.ref, id: "2" } };
  const lib = buildLibrary("one", organizationSettings.schema.parse({}), [project, other], [], []);
  expect(lib.path("p:1")).toContain("/atlas");
  expect(lib.path("p:2")).toContain("/other/atlas");
});

test("manual placement keeps a missing parent's position when its children appear beside a drop", () => {
  const nested = organizationSettings.schema.parse({
    root: { sort: "manual", order: ["p:a", "p:missing", "p:b", "p:c"] },
    projects: { missing: {}, d: { parent: "p:missing" } },
  });
  const registered = ["a", "b", "c", "d"].map((id) => ({ ...project, displayName: id, ref: { ...project.ref, id } }));
  const lib = buildLibrary("one", nested, registered, [], []);
  expect(lib.members("")).toEqual(["p:a", "p:d", "p:b", "p:c"]);
  const after = lib.nextSibling("p:a");
  expect(move(nested, lib.projects, "p:c", "", after).root.order).toEqual(["p:a", "p:c", "p:missing", "p:b"]);
  expect(move(nested, lib.projects, "p:c", "", "p:b").root.order).toEqual(["p:a", "p:missing", "p:c", "p:b"]);
  expect(move(nested, lib.projects, "p:missing", "p:a")).toBe(nested);
  const manual = setSort({ ...nested, root: {} }, lib.projects, "", "manual");
  expect(manual.root.order).toContain("p:missing");
});
