import { expect, test } from "vitest";
import { accountOptions, publishPreview, registerProjects, subscribeAccounts } from "../client/editor/accounts";
import { selectDefault } from "../client/editor/catalog";
import { applyPreset, editOrganization, openDraft } from "../client/editor/draft";
import { withAccount } from "../server/hooks";
import { changedDefaults, resolveDefaults } from "../shared/defaults";
import { organizationSettings, sharedTree } from "../shared/model";

const account = { provider: "codex", id: "2" };
const org = organizationSettings.schema.parse({
  folders: { dev: { name: "Dev", defaults: { provider: "codex", account } } },
  projects: { web: { parent: "f:dev" }, other: { parent: "f:dev", defaults: { provider: "claude" } } },
});

test("New workspace publishes only inherited account details, with independent cleanup per form", () => {
  const bridge = Reflect.get(globalThis, Symbol.for("paseo.better-projects.accounts.v1"));
  const first = publishPreview("one", org, "web");
  const next = publishPreview("one", org, "other");
  expect([...bridge.previews.values()]).toEqual([
    { host: "one", ready: true, provider: "codex", id: "2" },
    { host: "one", ready: true, provider: "claude" },
  ]);
  first();
  expect([...bridge.previews.values()]).toEqual([{ host: "one", ready: true, provider: "claude" }]);
  next();
  const loading = publishPreview("one", undefined, "web");
  const cleared = publishPreview("two", org, undefined);
  expect([...bridge.previews.values()]).toEqual([
    { host: "one", ready: false },
    { host: "two", ready: true },
  ]);
  loading();
  cleared();
  expect(bridge.previews.size).toBe(0);
});

test("inherited slots follow provider boundaries, opt-outs, profiles, and move warnings", () => {
  expect(resolveDefaults(org, "p:web")).toMatchObject({ account, sources: { account: { item: "f:dev" } } });
  expect(resolveDefaults(org, "p:other").account).toBeUndefined();
  const draft = openDraft(org, "p:web", "Web");
  const preset = applyPreset(draft, { name: "Work", kind: "profile", provider: "codex", account: { ...account, id: "3" } });
  const next = organizationSettings.schema.parse(editOrganization(org, "p:web", preset));
  expect(resolveDefaults(next, "p:web").account?.id).toBe("3");
  expect(resolveDefaults(next, "p:web", "beforeOverrides").account?.id).toBe("3");
  expect(changedDefaults(org, next)).toEqual(["p:web"]);
  expect(changedDefaults(org, structuredClone(org))).toEqual([]);
  draft.options.defaults = { inherit: false };
  expect(resolveDefaults(editOrganization(org, "p:web", draft), "p:web").account).toBeUndefined();
  draft.options.defaults = { account };
  expect(editOrganization(org, "p:web", draft).projects.web?.defaults).toEqual({ account });
  expect(selectDefault({ account }, "provider", "claude", { provider: "codex" })).not.toHaveProperty("account");
  expect(JSON.stringify(sharedTree.parse(next))).not.toContain("account");
});

test("a hint only follows a matching final provider and never overwrites a composer choice", () => {
  const request = { config: { cwd: "/example", provider: "codex/model" }, workspaceId: "ws", metadata: { codexAccount: "1", other: true } };
  expect(withAccount(request, account).metadata).toEqual({ ...request.metadata, "paseo-better-projects.account": account });
  expect(withAccount({ ...request, config: { ...request.config, provider: "claude" } }, account).metadata).toEqual(request.metadata);
  expect(withAccount(request, undefined)).toBe(request);
});

test("optional account choices follow host, provider and replacement without leaking across installations", () => {
  const key = Symbol.for("paseo.better-projects.accounts.v1");
  const bridge = Reflect.get(globalThis, key);
  let updates = 0;
  const unsubscribe = subscribeAccounts(() => updates++);
  const first = registerProjects("one");
  const second = registerProjects("one");
  first();
  expect(bridge.projects.has("one")).toBe(true);
  bridge.accounts.set("one", [
    { ...account, label: "Work" },
    { provider: "claude", id: "2", label: "Other" },
  ]);
  expect(accountOptions("one", "codex")).toEqual([{ value: "2", label: "Work (#2)" }]);
  expect(accountOptions("two", "codex")).toEqual([]);
  expect(updates).toBeGreaterThan(0);
  second();
  expect(bridge.projects.has("one")).toBe(false);
  bridge.accounts.delete("one");
  unsubscribe();
});
