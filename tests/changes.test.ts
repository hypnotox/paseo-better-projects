import { expect, test } from "vitest";
import { commitChange } from "../client/changes";
import { organizationSettings } from "../shared/model";
import { move } from "../shared/tree";

test("Undo compares the order actually persisted for a folder", async () => {
  const org = organizationSettings.schema.parse({
    folders: { docs: { name: "Docs", parent: "" } },
    projects: { a: { parent: "f:docs" }, b: { parent: "f:docs" } },
  });
  const next = move(
    org,
    [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ],
    "p:b",
    "f:docs",
    "p:a",
  );
  let saved = "";
  const result = await commitChange(next, async (value) => {
    saved = JSON.stringify(organizationSettings.schema.parse(value));
    return true;
  });
  expect(saved).toBe(JSON.stringify(result));
});
test("native success remains distinguishable when settings conflict", async () => {
  const org = organizationSettings.schema.parse({});
  await expect(commitChange(org, async () => false, "deleted")).rejects.toThrow("Project deleted");
  await expect(commitChange(org, async () => false, "renamed")).rejects.toThrow("Project renamed");
});

test("a transport failure after a native rename also reports partial success", async () => {
  const org = organizationSettings.schema.parse({});
  const offline = async () => {
    throw new Error("offline");
  };
  await expect(commitChange(org, offline, "renamed")).rejects.toThrow("Project renamed");
  await expect(commitChange(org, offline)).rejects.toThrow("offline");
});
