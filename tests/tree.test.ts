import { expect, test } from "vitest";
import { type Organization, organizationSettings, sharedTree } from "../shared/model";
import { addFolder, canMove, children, move, parentOf, removeFolder, removeProject, setSort } from "../shared/tree";

const projects = [
  { id: "a", name: "App10", recent: 10 },
  { id: "b", name: "app2", recent: 12 },
  { id: "c", name: "Cafe", recent: 18, pinned: true },
  { id: "d", name: "Dev", recent: 25 },
  { id: "e", name: "Echo", recent: 15 },
];
const org: Organization = {
  projects: { b: { hidden: true }, d: { parent: "f:inner", favorite: true } },
  folders: { outer: { name: "Work", sort: "recent" }, inner: { name: "Inside", parent: "f:outer", sort: "manual", order: ["p:d"] } },
  root: {},
  profiles: {},
  templates: {},
};

test("each sort includes mixed folders and projects with nested recency and pins", () => {
  expect(children(org, projects)).toEqual(["p:b", "p:a", "p:c", "p:e", "f:outer"]);
  expect(children(setSort(org, projects, "", "recent"), projects)).toEqual(["f:outer", "p:c", "p:e", "p:b", "p:a"]);
  expect(children(setSort(org, projects, "", "pinned"), projects)).toEqual(["p:c", "f:outer", "p:b", "p:a", "p:e"]);
  expect(children(org, projects, "f:outer")).toEqual(["f:inner"]);
  expect(children(org, projects, "f:inner")).toEqual(["p:d"]);
});

test("reordering captures the displayed order, including hidden siblings, and remembers it across sorts", () => {
  const recent = setSort(org, projects, "", "recent");
  const reordered = move(recent, projects, "p:e", "", "p:c");
  expect(reordered.root).toEqual({ sort: "manual", order: ["f:outer", "p:e", "p:c", "p:b", "p:a"] });
  expect(reordered.folders).toEqual(org.folders);
  expect(recent.root.sort).toBe("recent");
  const restored = setSort(setSort(reordered, projects, "", "name"), projects, "", "manual");
  const updated = [{ id: "new", name: "A" }, ...projects];
  expect(children(restored, updated)).toEqual(["f:outer", "p:e", "p:c", "p:b", "p:a", "p:new"]);
});

test("first choosing manual uses the current display and a drop at the end appends", () => {
  const manual = setSort(org, projects, "", "manual");
  expect(children(manual, projects)).toEqual(children(org, projects));
  const moved = move(manual, projects, "p:a", "", "");
  expect(children(moved, projects)).toEqual(["p:b", "p:c", "p:e", "f:outer", "p:a"]);
});

test("insertion between children affects only the destination sort and removes stale source positions", () => {
  const source = setSort(org, projects, "", "manual");
  const moved = move(source, projects, ["p:c", "p:b", "p:c"], "f:outer", "f:inner");
  expect(children(moved, projects, "f:outer")).toEqual(["p:c", "p:b", "f:inner"]);
  expect(moved.folders.outer?.sort).toBe("manual");
  expect(moved.folders.inner).toEqual(org.folders.inner);
  expect(moved.root.order).toEqual(["p:a", "p:e", "f:outer"]);
  expect(moved.projects.b).toEqual({ hidden: true, parent: "f:outer" });
  expect(parentOf(source, "p:b")).toBe("");
});

test("dropping onto a sorted folder keeps its mode and moving back to root retains project settings", () => {
  const moved = move(org, projects, "p:b", "f:outer");
  expect(moved.folders.outer?.sort).toBe("recent");
  expect(children(moved, projects, "f:outer")).toEqual(["f:inner", "p:b"]);
  const back = move(moved, projects, "p:b", "");
  expect(parentOf(back, "p:b")).toBe("");
  expect(back.projects.b?.hidden).toBe(true);
  expect(children(back, projects)).toEqual(children(org, projects));
});

test("a bulk folder drop appends only newcomers to the manual order", () => {
  const manual = setSort(org, projects, "", "manual");
  const moved = move(manual, projects, ["p:b", "p:d", "p:a"], "");
  expect(children(moved, projects)).toEqual([...children(manual, projects), "p:d"]);
  expect(moved.folders.inner?.order).toEqual([]);
});

test("tied display names retain host order and duplicate or stale manual IDs stay out of the list", () => {
  const names = [
    { id: "c", name: "Café" },
    { id: "a", name: "Cafe" },
  ];
  expect(children(org, names)).toEqual(["p:c", "p:a", "f:outer"]);
  const manual: Organization = { ...org, root: { sort: "manual", order: ["p:a", "p:a", "p:removed", "f:inner", "p:c"] } };
  expect(children(manual, names)).toEqual(["p:a", "p:c", "f:outer"]);
});

test("invalid drops are atomic, and dropping on the same position is a no-op", () => {
  expect(canMove(org, "f:outer", "f:inner")).toBe(false);
  expect(canMove(org, "f:inner", "f:inner")).toBe(false);
  expect(canMove(org, "f:inner", "p:d")).toBe(false);
  expect(canMove(org, "p:a", "f:missing")).toBe(false);
  expect(move(org, projects, ["p:a", "f:outer"], "f:inner")).toBe(org);
  expect(move(org, projects, "p:a", "", "p:d")).toBe(org);
  expect(move(org, projects, "p:a", "", "p:c")).toBe(org);
  expect(move(org, projects, "f:inner", "f:outer")).toBe(org);
});

test("a project with no settings accepts projects and folders, keeping child order and preventing mixed cycles", () => {
  const nested = move(org, projects, ["p:b", "f:outer"], "p:a");
  expect(children(nested, projects, "p:a")).toEqual(["p:b", "f:outer"]);
  expect(children(nested, projects)).toEqual(["p:a", "p:c", "p:e"]);
  expect(canMove(nested, "p:a", "p:d")).toBe(false);
  expect(move(nested, projects, ["p:e", "p:a"], "f:inner")).toBe(nested);
  expect(move(nested, projects, "p:e", "p:missing")).toBe(nested);
  const ordered = move(nested, projects, "p:e", "p:a", "f:outer");
  expect(ordered.projects.a).toMatchObject({ sort: "manual", order: ["p:b", "p:e", "f:outer"] });
  const moved = move(ordered, projects, ["p:b", "p:a"], "p:c");
  expect(children(moved, projects, "p:c")).toEqual(["p:a"]);
  expect(children(moved, projects, "p:a")).toEqual(["p:b", "p:e", "f:outer"]);
  expect(parentOf(moved, "p:d")).toBe("f:inner");
  expect(move(moved, projects, "p:b", "").projects.a?.order).toEqual(["p:e", "f:outer"]);
});

test("a parent's activity includes later and earlier children regardless of registration order", () => {
  const nested = move(org, projects, ["p:c", "f:outer"], "p:e");
  for (const sort of ["recent", "pinned"] as const) {
    const sorted = setSort(nested, projects, "", sort);
    expect(children(sorted, projects)[0]).toBe("p:e");
    expect(children(sorted, [...projects].reverse())[0]).toBe("p:e");
  }
});

test("only empty folders can be deleted and their manual position is removed", () => {
  expect(removeFolder(org, "f:outer")).toBe(org);
  expect(removeFolder(org, "f:inner")).toBe(org);
  const empty = move(org, projects, "p:d", "f:outer", "f:inner");
  const removed = removeFolder(empty, "f:inner");
  expect(removed.folders.inner).toBeUndefined();
  expect(removed.folders.outer?.order).toEqual(["p:d"]);
  expect(empty.folders.inner).toBeDefined();
});

test("an externally removed project cannot strand its former folder", () => {
  expect(removeFolder(org, "f:inner", new Set(["d"]))).toBe(org);
  const removed = removeFolder(org, "f:inner", new Set(["b"]));
  expect(removed.folders.inner).toBeUndefined();
  expect(removed.projects.d).toBeUndefined();
  expect(removed.projects.b).toEqual(org.projects.b);
});

test("the first subfolder under an unconfigured project survives settings and shared tree round trips", () => {
  const nested = addFolder(org, "p:a", "sub", "Sub");
  const saved = organizationSettings.schema.parse(nested);
  expect(saved.folders.sub?.parent).toBe("p:a");
  expect(organizationSettings.schema.parse(sharedTree.parse(saved))).toEqual(saved);
  expect(removeProject(saved, "p:a")).toBe(saved);
});

test("removing a project clears its position only when its children have moved out", () => {
  const nested = move(org, projects, "p:c", "p:d");
  expect(removeProject(nested, "p:d")).toBe(nested);
  expect(removeFolder(nested, "f:inner", new Set(["c"]))).toBe(nested);
  const cleared = move(nested, projects, "p:c", "");
  const removed = removeProject(cleared, "p:d");
  expect(removed.folders.inner?.order).toEqual([]);
  expect(removed.projects.d).toBeUndefined();
  expect(organizationSettings.schema.parse(removed)).toEqual(removed);
});
