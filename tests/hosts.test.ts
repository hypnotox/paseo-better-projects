import { expect, test } from "vitest";
import { hostDirectory } from "../client/hosts";
import { organizationSettings, sharedTree } from "../shared/model";

test("connected installations share visible organization locally without exposing private settings", () => {
  const org = organizationSettings.schema.parse({
    folders: { dev: { name: "Dev", defaults: { prompt: "hidden" } } },
    projects: { one: { key: "A", defaults: { model: "private" } } },
    templates: { one: { name: "test", prompt: "secret" } },
  });
  const tree = sharedTree.parse(org);
  expect(tree.folders.dev).toEqual({ name: "Dev" });
  expect(tree.projects.one).toEqual({ key: "A" });
  expect(tree).not.toHaveProperty("templates");
  const one = hostDirectory.register();
  const two = hostDirectory.register();
  one.update("one", tree);
  two.update("two", sharedTree.parse({ projects: { one: { key: "B" } } }));
  expect(hostDirectory.read().get("one")?.org?.projects.one?.key).toBe("A");
  expect(hostDirectory.read().get("two")?.org?.projects.one?.key).toBe("B");
  one.close();
  expect(hostDirectory.read().has("one")).toBe(false);
  two.close();
});

test("a peer supplies its own AWF lookup even when project IDs coincide", async () => {
  const one = hostDirectory.register(async () => [{ projectId: "same", version: "0.70.0" }]);
  const two = hostDirectory.register(async () => [{ projectId: "same", version: "0.69.0" }]);
  try {
    one.update("one", sharedTree.parse({}));
    two.update("two", null);
    expect(await hostDirectory.read().get("one")?.loadAwf?.({ serverId: "one" })).toEqual([{ projectId: "same", version: "0.70.0" }]);
    expect(await hostDirectory.read().get("two")?.loadAwf?.({ serverId: "two" })).toEqual([{ projectId: "same", version: "0.69.0" }]);
  } finally {
    one.close();
    two.close();
  }
});

test("a failed peer update preserves its last tree and signals stale presentation until recovery", () => {
  const view = hostDirectory.register();
  const tree = sharedTree.parse({ projects: { hidden: { hidden: true } } });
  view.update("peer", tree);
  view.update("peer", null);
  expect(hostDirectory.read().get("peer")?.org?.projects.hidden?.hidden).toBe(true);
  expect(hostDirectory.read().get("peer")?.unavailable).toBe(true);
  view.update("peer", tree);
  expect(hostDirectory.read().get("peer")?.unavailable).toBe(false);
  view.close();
  expect(hostDirectory.read().has("peer")).toBe(false);
});
