import { awfVersionsDirectory } from "paseo-plugin-core/contracts/awf";
import { expect, test, vi } from "vitest";
import { awfFilter, awfForHost, loadVersions } from "../client/awf";

const directory = awfVersionsDirectory();
const roots = [
  { hostId: "one", ref: { id: "same" }, rootPath: "/one" },
  { hostId: "two", ref: { id: "same" }, rootPath: "/two" },
];

test("AWF-only hosts supply independent versions without registering trees", async ({ onTestFinished }) => {
  const one = vi.fn(async () => [{ projectId: "same", version: "0.70.0" }]);
  onTestFinished(directory.register("one", one));
  onTestFinished(directory.register("two", async () => [{ projectId: "same", version: null }]));
  const providers = directory.read();
  const a = awfForHost(providers, "one", roots, []);
  const b = awfForHost(providers, "two", roots, []);
  if (!a || !b) throw new Error("Missing provider");
  const results = await Promise.all([loadVersions(a), loadVersions(b)]);
  expect(one).toHaveBeenCalledWith({ serverId: "one" });
  expect(awfForHost(providers, "one", roots, results)?.versions?.get("same")).toBe("0.70.0");
  expect(awfForHost(providers, "two", roots, results)?.versions?.get("same")).toBeNull();
});

test("replaced providers and changed roots cannot reuse stale results", async ({ onTestFinished }) => {
  const remove = directory.register("one", async () => [{ projectId: "same", version: "0.70.0" }]);
  onTestFinished(remove);
  const old = awfForHost(directory.read(), "one", roots, []);
  if (!old) throw new Error("Missing provider");
  const pending = loadVersions(old);
  const previous = directory.read();
  const close = directory.register("one", async () => {
    throw new Error("offline");
  });
  onTestFinished(close);
  remove();
  const late = await pending;
  expect(
    awfForHost(
      previous,
      "one",
      roots.map((p) => ({ ...p, rootPath: "/new" })),
      [late],
    )?.versions,
  ).toBeUndefined();
  const replacement = awfForHost(directory.read(), "one", roots, [late]);
  if (!replacement) throw new Error("Missing replacement");
  expect(replacement.versions).toBeUndefined();
  const failed = await loadVersions(replacement);
  expect(awfForHost(directory.read(), "one", roots, [late, failed])?.versions).toBeNull();
  close();
  expect(awfForHost(directory.read(), "one", roots, [failed])).toBeUndefined();
});

test("the filter skips absent providers and clears when the last provider disappears", () => {
  const host = { label: "one" };
  const lib = { projects: [{ id: "same" }] };
  const absent = { host: { label: "other" }, lib, provider: undefined };
  const pending = { host, lib, provider: { versions: undefined } };
  const failed = { host, lib, provider: { versions: null } };
  const unreadable = { host, lib, provider: { versions: new Map([["same", null]]) } };
  expect(awfFilter([absent, pending], true)).toEqual({ hasAwf: true, adoptersOnly: true, loadingAwf: true, incompleteAwf: [] });
  for (const entry of [failed, unreadable]) {
    expect(awfFilter([absent, entry], true).incompleteAwf).toEqual(["one"]);
    expect(awfFilter([absent, entry], false).incompleteAwf).toEqual([]);
  }
  expect(awfFilter([absent], true)).toEqual({ hasAwf: false, adoptersOnly: false, loadingAwf: false, incompleteAwf: [] });
});

test("an invalid provider response fails the host lookup without showing partial badges", async () => {
  const result = await loadVersions({
    serverId: "one",
    roots: "[]",
    load: async () => [
      { projectId: "same", version: "0.70.0" },
      { projectId: "", version: null },
    ],
  });
  expect(result.versions).toBeNull();
});
