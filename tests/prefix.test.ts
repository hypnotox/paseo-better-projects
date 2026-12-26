import type { PluginHookRequests, PluginSettingsState } from "@getpaseo/plugin/server";
import { WORKSPACE_PREFIX_KEY } from "paseo-plugin-core/contracts/better-projects";
import type { Adapter } from "paseo-plugin-core/runtime";
import { type Json, ModuleHost } from "paseo-plugin-core/runtime/modules";
import type { PaseoApi, PaseoWorkspace, PaseoWorkspaceUpdate } from "paseo-plugin-core/sdk";
import { beforeAll, expect, test, vi } from "vitest";
import { id } from "../paseo-plugin.json";
import feature from "../server/feature";
import { WorkspacePrefixCoordinator } from "../server/prefix";
import { type Organization, organizationSettings } from "../shared/model";
import { planWorkspacePrefixSync, prefixWorkspaceTitle } from "../shared/prefix";

type SettingsState = PluginSettingsState<typeof organizationSettings.schema>;

const runtime = new ModuleHost();
beforeAll(async () => {
  await runtime.start([{ id, feature }]);
  return () => runtime.close();
});
const invoke: Adapter["invoke"] = async (_paseo, operation, input, signal = new AbortController().signal) =>
  (await runtime.execute(id, operation, input, {}, signal)).value;

function makeOrg(projects: Record<string, { key?: string }>): Organization {
  return organizationSettings.schema.parse({ projects });
}

function makeWorkspace(overrides: Partial<PaseoWorkspace> & { id: string }): PaseoWorkspace {
  return {
    projectId: "prj_1",
    projectDisplayName: "better-projects",
    projectRootPath: "/repo/better-projects",
    projectKind: "git",
    workspaceKind: "local_checkout",
    name: overrides.title ?? "better-projects",
    title: null,
    background: false,
    internal: false,
    archivingAt: null,
    metadata: {},
    status: "done",
    statusEnteredAt: null,
    activityAt: null,
    scripts: [],
    ...overrides,
  } as PaseoWorkspace;
}

class FakeHost {
  readonly adapter = { invoke: vi.fn(invoke) };
  readonly workspaces = new Map<string, PaseoWorkspace>();
  readonly projects: Array<{ projectId: string; projectRootPath: string }> = [
    { projectId: "prj_1", projectRootPath: "/repo/better-projects" },
  ];
  readonly calls: Array<["title", string, string | null] | ["meta", string, Record<string, unknown>]> = [];
  settingsState: SettingsState;
  readonly settingsListeners = new Set<(state: SettingsState) => void | Promise<void>>();
  observer:
    | {
        snapshot: (page: { entries: PaseoWorkspace[]; pageInfo: { hasMore: boolean; nextCursor: string | null } }) => void;
        update: (message: { type: "workspace_update"; payload: PaseoWorkspaceUpdate }) => void;
        error: (error: unknown) => void;
      }
    | undefined;
  failNextTitle = false;
  failNextMetadata = false;
  asyncEcho = false;
  readSettingsGate: Promise<void> = Promise.resolve();
  onTitleWritten?: ((id: string, title: string | null) => void) | undefined;
  echoTitleTransform?: ((title: string | null) => string | null) | undefined;

  constructor(initial: SettingsState) {
    this.settingsState = initial;
  }

  settings() {
    return {
      read: async () => {
        const snapshot = this.settingsState;
        await this.readSettingsGate;
        return snapshot;
      },
      subscribe: (listener: (state: SettingsState) => void | Promise<void>) => {
        this.settingsListeners.add(listener);
        return () => {
          this.settingsListeners.delete(listener);
        };
      },
    };
  }

  emitSettings(next: SettingsState) {
    this.settingsState = next;
    for (const listener of this.settingsListeners) void listener(next);
  }

  putWorkspace(ws: PaseoWorkspace, emit = false) {
    this.workspaces.set(ws.id, ws);
    if (emit) {
      this.observer?.update({ type: "workspace_update", payload: { kind: "upsert", workspace: ws } });
    }
  }

  updateWorkspace(id: string, patch: Partial<PaseoWorkspace>) {
    const existing = this.workspaces.get(id);
    if (!existing) throw new Error(`Missing workspace ${id}`);
    this.putWorkspace({ ...existing, ...patch }, true);
  }

  paseo(): PaseoApi {
    return {
      projects: {
        list: async () => ({ requestId: "req", projects: this.projects }),
      },
      workspaces: {
        list: async (options?: { subscribe?: Record<string, never> }) => {
          const page = { entries: [...this.workspaces.values()], pageInfo: { hasMore: false, nextCursor: null } };
          if (!options?.subscribe) return page;
          return {
            ...page,
            subscriptionId: "sub_1",
            subscription: {
              subscribe: (obs: NonNullable<FakeHost["observer"]>) => {
                this.observer = obs;
                obs.snapshot(page);
                return () => {
                  this.observer = undefined;
                };
              },
              release: async () => {},
            },
          };
        },
        ref: (idOrWs: string | PaseoWorkspace) => {
          const id = typeof idOrWs === "string" ? idOrWs : idOrWs.id;
          return {
            setTitle: async (title: string | null) => {
              this.calls.push(["title", id, title]);
              if (this.failNextTitle) {
                this.failNextTitle = false;
                throw new Error("setTitle failed");
              }
              const cur = this.workspaces.get(id);
              if (cur) {
                const echoed = this.echoTitleTransform ? this.echoTitleTransform(title) : title;
                const updated: PaseoWorkspace = { ...cur, title: echoed, name: echoed ?? cur.name };
                if (this.asyncEcho) {
                  this.workspaces.set(id, updated);
                  setTimeout(() => this.observer?.update({ type: "workspace_update", payload: { kind: "upsert", workspace: updated } }), 0);
                } else {
                  this.putWorkspace(updated, true);
                }
              }
              this.onTitleWritten?.(id, title);
              return { title };
            },
            setMetadata: async (patch: Record<string, unknown>) => {
              this.calls.push(["meta", id, patch]);
              if (this.failNextMetadata) {
                this.failNextMetadata = false;
                throw new Error("metadata write failed");
              }
              const cur = this.workspaces.get(id);
              if (cur) {
                const nextMeta: Record<string, unknown> = { ...(cur.metadata ?? {}) };
                for (const [k, v] of Object.entries(patch)) {
                  if (v === null) delete nextMeta[k];
                  else nextMeta[k] = v;
                }
                const updated = { ...cur, metadata: nextMeta } as PaseoWorkspace;
                if (this.asyncEcho) {
                  this.workspaces.set(id, updated);
                  setTimeout(() => this.observer?.update({ type: "workspace_update", payload: { kind: "upsert", workspace: updated } }), 0);
                } else {
                  this.putWorkspace(updated, true);
                }
              }
            },
          };
        },
      },
    } as unknown as PaseoApi;
  }
}

test("the next hook retries failed runtime plans once, without retrying failed Paseo writes", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  host.putWorkspace(makeWorkspace({ id: "retry", title: "First" }));
  host.putWorkspace(makeWorkspace({ id: "failed-write", title: "Second" }));
  host.failNextTitle = true;
  const errors: unknown[] = [];
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter, (error) => errors.push(error));
  const paseo = host.paseo();
  const changed = new Error("Runtime generation changed during operation");
  host.adapter.invoke.mockRejectedValueOnce(changed);
  await coordinator.start(paseo);
  await coordinator.flush();
  expect(errors).toContain(changed);
  expect(host.calls).toEqual([["title", "failed-write", "PBP - Second"]]);

  const denied = new Error("denied");
  host.adapter.invoke.mockClear().mockRejectedValueOnce(denied);
  await Promise.all([coordinator.start(paseo), coordinator.start(paseo)]);
  await coordinator.flush();
  expect(host.adapter.invoke).toHaveBeenCalledTimes(1);
  expect(errors).toContain(denied);
  expect(host.calls).toHaveLength(1);

  await coordinator.start(paseo);
  await coordinator.flush();
  expect(host.calls.slice(1)).toEqual([
    ["title", "retry", "PBP - First"],
    ["meta", "retry", { [WORKSPACE_PREFIX_KEY]: "PBP" }],
  ]);
  host.adapter.invoke.mockClear();
  await coordinator.start(paseo);
  await coordinator.flush();
  expect(host.adapter.invoke).not.toHaveBeenCalled();
  coordinator.stop();
});

test("prefix planning discards an outdated response after a rename or archive", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  host.putWorkspace(makeWorkspace({ id: "w1", title: "First", metadata: { unrelated: "private" } }));
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter);
  host.adapter.invoke.mockImplementationOnce(async (...args) => {
    host.updateWorkspace("w1", { title: "Latest" });
    return invoke(...args);
  });
  await coordinator.start(host.paseo());
  await coordinator.flush();
  expect(host.adapter.invoke.mock.calls[0]?.slice(1, 3)).toEqual(["workspace.prefix.plan", { title: "First", prefix: null, key: "PBP" }]);
  expect(host.calls).toEqual([
    ["title", "w1", "PBP - Latest"],
    ["meta", "w1", { [WORKSPACE_PREFIX_KEY]: "PBP" }],
  ]);

  host.adapter.invoke.mockImplementationOnce(async (...args) => {
    coordinator.onWorkspaceArchived("w1");
    return invoke(...args);
  });
  host.updateWorkspace("w1", { title: "Archived" });
  await coordinator.flush();
  expect(host.calls).toHaveLength(2);
  coordinator.stop();
});

test.each(["invalid settings", "stop"])("creation discards an in-flight plan after %s", async (event) => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "OLD" } }) });
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter);
  const paseo = host.paseo();
  await coordinator.start(paseo);
  host.adapter.invoke.mockImplementationOnce(async (...args) => {
    if (event === "stop") coordinator.stop();
    else host.emitSettings({ status: "invalid", revision: "2", error: "corrupt" });
    return invoke(...args);
  });
  const request = {
    source: { kind: "directory", path: "/repo/better-projects" },
    title: "Test",
  } as PluginHookRequests["workspace.create.before"];
  expect(await coordinator.prepareCreate(request, paseo)).toBeUndefined();
  expect(host.adapter.invoke).toHaveBeenCalledTimes(1);
  coordinator.stop();
});

test("creation keeps the original request when the runtime rejects a plan", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  const errors: unknown[] = [];
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter, (error) => errors.push(error));
  const denied = new Error("denied");
  host.adapter.invoke.mockRejectedValueOnce(denied);
  const request = {
    source: { kind: "directory", path: "/repo/better-projects" },
    title: "Topic",
  } as PluginHookRequests["workspace.create.before"];
  expect(await coordinator.prepareCreate(request, host.paseo())).toBeUndefined();
  expect(errors).toEqual([denied]);
  coordinator.stop();
});

test("the Better Projects guard stops a transformed title containing only the active prefix", async ({ onTestFinished }) => {
  const host = new ModuleHost();
  const execute = vi.fn(() => true);
  const operation = "workspace.title.set";
  const transform = vi.fn((input: Json) => input).mockReturnValueOnce({ topic: " PBP   - ", prefix: "PBP" });
  await host.start([
    { id, feature },
    { id: "titles", feature: { operations: { [operation]: { validate() {}, execute } } } },
    { id: "transform", feature: { hooks: { [operation]: { transform } } } },
  ]);
  onTestFinished(() => host.close());
  const signal = new AbortController().signal;
  await expect(host.execute("titles", operation, { topic: "Design", prefix: "PBP" }, {}, signal)).rejects.toThrow(`denied by ${id}`);
  expect(execute).not.toHaveBeenCalled();
  await host.execute("titles", operation, { topic: "PBP - Design", prefix: "PBP" }, {}, signal);
  await host.execute("titles", operation, { topic: "PBP - ", prefix: null }, {}, signal);
  expect(execute).toHaveBeenCalledTimes(2);
});

test("prefixes active titled workspaces, preserves untitled ones for auto-titling, and skips background/internal/archiving", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  host.putWorkspace(makeWorkspace({ id: "titled", title: "Fix sidebar" }));
  host.putWorkspace(makeWorkspace({ id: "untitled", title: null }));
  host.putWorkspace(makeWorkspace({ id: "bg", title: "Background", background: true }));
  host.putWorkspace(makeWorkspace({ id: "internal", title: "Internal", internal: true }));
  host.putWorkspace(makeWorkspace({ id: "archiving", title: "Archiving", archivingAt: "2026-12-25T00:00:00Z" }));

  const errors: unknown[] = [];
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter, (e) => errors.push(e));
  await coordinator.start(host.paseo());
  await coordinator.flush();

  expect(errors).toEqual([]);
  expect(host.workspaces.get("titled")?.title).toBe("PBP - Fix sidebar");
  expect(host.workspaces.get("titled")?.metadata?.[WORKSPACE_PREFIX_KEY]).toBe("PBP");
  // Untitled workspace gets metadata tag only — never setTitle — so Paseo auto-titling keeps running.
  expect(host.workspaces.get("untitled")?.title).toBeNull();
  expect(host.workspaces.get("untitled")?.metadata?.[WORKSPACE_PREFIX_KEY]).toBe("PBP");
  // Skipped workspaces are untouched.
  expect(host.workspaces.get("bg")?.title).toBe("Background");
  expect(host.workspaces.get("internal")?.title).toBe("Internal");
  expect(host.workspaces.get("archiving")?.title).toBe("Archiving");

  // Once Paseo auto-titles the untitled workspace, Better Projects prefixes it immediately.
  host.updateWorkspace("untitled", { title: "Auto generated topic" });
  await coordinator.flush();
  expect(host.workspaces.get("untitled")?.title).toBe("PBP - Auto generated topic");

  // Title is written before metadata (crash-safe ordering).
  const firstTitledCalls = host.calls.filter(([, id]) => id === "titled").map(([kind]) => kind);
  expect(firstTitledCalls).toEqual(["title", "meta"]);
  coordinator.stop();
});

test("a fresh prompt stays replaceable until Paseo names the workspace", async ({ onTestFinished }) => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter);
  await coordinator.start(host.paseo());
  const prompt = "Can you help me fix the sidebar?";
  const metadata = { [WORKSPACE_PREFIX_KEY]: "PBP" };
  host.putWorkspace(makeWorkspace({ id: "new", title: prompt, createdAt: new Date().toISOString(), metadata }), true);
  await coordinator.flush();
  expect(host.calls).toEqual([]);

  // Paseo only replaces a title that still matches its provisional prompt.
  if (host.workspaces.get("new")?.title === prompt) host.updateWorkspace("new", { title: "Fix sidebar" });
  await coordinator.flush();
  expect(host.workspaces.get("new")?.title).toBe("PBP - Fix sidebar");
  host.updateWorkspace("new", { title: "Manual rename" });
  await coordinator.flush();
  await vi.advanceTimersByTimeAsync(60_000);
  await coordinator.flush();
  expect(host.calls).toEqual([
    ["title", "new", "PBP - Fix sidebar"],
    ["title", "new", "PBP - Manual rename"],
  ]);
  coordinator.stop();
});

test("a recent snapshot waits only the remaining minute and uses the latest project key", async ({ onTestFinished }) => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "OLD" } }) });
  const createdAt = new Date(Date.now() - 55_000).toISOString();
  host.putWorkspace(makeWorkspace({ id: "recent", title: "First prompt", createdAt }));
  host.putWorkspace(makeWorkspace({ id: "old", title: "Existing", createdAt: new Date(Date.now() - 90_000).toISOString() }));
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter);
  await coordinator.start(host.paseo());
  await coordinator.flush();
  expect(host.workspaces.get("old")?.title).toBe("OLD - Existing");
  await vi.advanceTimersByTimeAsync(3_000);
  host.updateWorkspace("recent", { metadata: { [WORKSPACE_PREFIX_KEY]: "OLD" } });
  host.emitSettings({ status: "ready", revision: "2", values: makeOrg({ prj_1: { key: "NEW" } }) });
  await coordinator.flush();
  expect(host.workspaces.get("recent")?.title).toBe("First prompt");
  await vi.advanceTimersByTimeAsync(2_000);
  await coordinator.flush();
  expect(host.workspaces.get("recent")?.title).toBe("NEW - First prompt");
  expect(host.workspaces.get("recent")?.metadata?.[WORKSPACE_PREFIX_KEY]).toBe("NEW");
  coordinator.stop();
});

test("archiving or stopping cancels outstanding naming waits", async ({ onTestFinished }) => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  const createdAt = new Date().toISOString();
  for (const id of ["archived", "stopped"]) host.putWorkspace(makeWorkspace({ id, title: "Initial", createdAt }));
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter);
  await coordinator.start(host.paseo());
  await coordinator.flush();
  coordinator.onWorkspaceArchived("archived");
  expect(vi.getTimerCount()).toBe(1);
  coordinator.stop();
  expect(vi.getTimerCount()).toBe(0);
  expect(host.calls).toEqual([]);
});

test("reconciles key changes, key removals, manual renames, and pauses when settings become invalid", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  host.putWorkspace(makeWorkspace({ id: "w1", title: "PBP - Design", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }));

  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter, () => {});
  await coordinator.start(host.paseo());
  await coordinator.flush();
  expect(host.calls).toEqual([]);

  // Invalid settings pause reconciliation and never strip prefixes.
  host.emitSettings({ status: "invalid", revision: "2", error: "corrupt" });
  await coordinator.flush();
  expect(host.workspaces.get("w1")?.title).toBe("PBP - Design");
  expect(host.calls).toEqual([]);

  // Changing key PBP -> BP strips PBP and applies BP.
  host.emitSettings({ status: "ready", revision: "3", values: makeOrg({ prj_1: { key: "BP" } }) });
  await coordinator.flush();
  expect(host.workspaces.get("w1")?.title).toBe("BP - Design");
  expect(host.workspaces.get("w1")?.metadata?.[WORKSPACE_PREFIX_KEY]).toBe("BP");

  // Manual UI rename dropping the prefix gets prefixed again.
  host.updateWorkspace("w1", { title: "Renamed in Paseo" });
  await coordinator.flush();
  expect(host.workspaces.get("w1")?.title).toBe("BP - Renamed in Paseo");

  // Clearing the key strips BP and clears metadata.
  host.emitSettings({ status: "ready", revision: "4", values: makeOrg({ prj_1: {} }) });
  await coordinator.flush();
  expect(host.workspaces.get("w1")?.title).toBe("Renamed in Paseo");
  expect(host.workspaces.get("w1")?.metadata?.[WORKSPACE_PREFIX_KEY]).toBeUndefined();

  coordinator.stop();
});

test("does not spin when Paseo rejects or echoes a non-converging title, but retries on a new title", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  host.failNextTitle = true;
  host.putWorkspace(makeWorkspace({ id: "w1", title: "Broken" }));

  const errors: unknown[] = [];
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter, (e) => errors.push(e));
  await coordinator.start(host.paseo());
  await coordinator.flush();

  expect(errors).toHaveLength(1);
  expect(host.calls.filter(([kind]) => kind === "title")).toHaveLength(1);

  // A new title from the user retries cleanly and converges.
  host.updateWorkspace("w1", { title: "Recovered" });
  await coordinator.flush();
  expect(host.workspaces.get("w1")?.title).toBe("PBP - Recovered");
  coordinator.stop();
});

test("stops retrying when Paseo echoes a transformed non-converging title and retains daemon title", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  host.echoTitleTransform = () => "Truncated without prefix";
  host.putWorkspace(makeWorkspace({ id: "w1", title: "Original" }));

  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter, () => {});
  await coordinator.start(host.paseo());
  await coordinator.flush();

  // At most one write for "Original" and one for the transformed echo "Truncated without prefix", then stops.
  expect(host.calls.filter(([kind]) => kind === "title").length).toBeLessThanOrEqual(2);
  // Clearing the key later must not fabricate "Original" from a stale optimistic title.
  host.echoTitleTransform = undefined;
  host.emitSettings({ status: "ready", revision: "2", values: makeOrg({ prj_1: {} }) });
  await coordinator.flush();
  expect(host.workspaces.get("w1")?.title).toBe("Truncated without prefix");
  coordinator.stop();
});

test("clears attempted guard on async echoes and preserves concurrent user renames during sync", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  host.asyncEcho = true;
  host.putWorkspace(makeWorkspace({ id: "w1", title: "PBP - Fix auth", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }));

  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter, () => {});
  await coordinator.start(host.paseo());
  await coordinator.flush();

  // Repeat the exact same manual unprefixed rename twice with async daemon echoes.
  for (let i = 0; i < 2; i++) {
    host.updateWorkspace("w1", { title: "Fix auth" });
    await coordinator.flush();
    await new Promise((resolve) => setTimeout(resolve, 15));
    await coordinator.flush();
    expect(host.workspaces.get("w1")?.title).toBe("PBP - Fix auth");
  }

  // Concurrent rename arriving between setTitle and setMetadata is preserved and prefixed.
  host.asyncEcho = false;
  host.putWorkspace(makeWorkspace({ id: "w2", title: "First", metadata: {} }), true);
  let injected = false;
  host.onTitleWritten = (id) => {
    if (id === "w2" && !injected) {
      injected = true;
      host.updateWorkspace("w2", { title: "User concurrent rename" });
    }
  };
  await coordinator.flush();
  expect(host.workspaces.get("w2")?.title).toBe("PBP - User concurrent rename");
  coordinator.stop();
});

test("recovers cleanly after a workspace feed disconnect without letting stale settings overwrite newer revisions", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "OLD" } }) });
  let releaseRead!: () => void;
  host.readSettingsGate = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  host.putWorkspace(makeWorkspace({ id: "w1", title: "Alpha" }));
  const errors: unknown[] = [];
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter, (e) => errors.push(e));
  const paseo = host.paseo();
  const starting = coordinator.start(paseo);
  // Newer revision arrives via subscribe before the initial settings.read() finishes.
  host.emitSettings({ status: "ready", revision: "2", values: makeOrg({ prj_1: { key: "PBP" } }) });
  releaseRead();
  await starting;
  await coordinator.flush();
  expect(host.workspaces.get("w1")?.title).toBe("PBP - Alpha");

  // Fatal stream disconnect resets feed readiness; subsequent start() reconnects and reconciles.
  host.observer?.error(new Error("stream lost"));
  expect(errors).toHaveLength(1);
  host.workspaces.set("w2", makeWorkspace({ id: "w2", title: "Beta" }));
  await coordinator.start(paseo);
  await coordinator.flush();
  expect(host.workspaces.get("w2")?.title).toBe("PBP - Beta");
  coordinator.stop();
});

test("bounds oscillating external renames at MAX_SYNC_PASSES and reports non-convergence", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  let step = 0;
  host.echoTitleTransform = () => `Oscillate ${++step}`;
  host.putWorkspace(makeWorkspace({ id: "w1", title: "Oscillate 0" }));

  const errors: unknown[] = [];
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter, (e) => errors.push(e));
  await coordinator.start(host.paseo());
  await coordinator.flush();

  expect(host.calls.filter(([kind]) => kind === "title")).toHaveLength(5);
  expect(errors.some((e) => e instanceof Error && /did not converge/.test(e.message))).toBe(true);
  coordinator.stop();
});

test("workspace.create.before tags metadata and prefixes explicit titles without touching untitled or background requests", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter, () => {});
  const paseo = host.paseo();

  // Directory creation by path resolves projectRootPath, tags metadata, leaves untitled title omitted.
  const untitledReq = { source: { kind: "directory", path: "/repo/better-projects" } } as PluginHookRequests["workspace.create.before"];
  const tagged = await coordinator.prepareCreate(untitledReq, paseo);
  expect(tagged?.metadata?.[WORKSPACE_PREFIX_KEY]).toBe("PBP");
  expect(tagged?.title).toBeUndefined();

  // Explicit title is prefixed idempotently.
  const titledReq = {
    source: { kind: "worktree", projectId: "prj_1" },
    title: "Refactor tree",
  } as PluginHookRequests["workspace.create.before"];
  const prefixed = await coordinator.prepareCreate(titledReq, paseo);
  expect(prefixed?.title).toBe("PBP - Refactor tree");
  expect(prefixed?.metadata?.[WORKSPACE_PREFIX_KEY]).toBe("PBP");

  const firstAgentContext = { prompt: "  Could you   refactor the project tree and make the sidebar easier to navigate?\nThanks" };
  const excerpt = "Could you refactor the project tree and make the sidebar eas";
  const provisional = await coordinator.prepareCreate({ ...titledReq, firstAgentContext, title: excerpt }, paseo);
  expect(provisional?.title).toBe(excerpt);
  expect(provisional?.metadata?.[WORKSPACE_PREFIX_KEY]).toBe("PBP");
  const custom = await coordinator.prepareCreate({ ...titledReq, firstAgentContext }, paseo);
  expect(custom?.title).toBe("PBP - Refactor tree");

  // Background, internal, agent.background, agent.internal, or inherited-background requests are skipped.
  for (const skipped of [
    { source: { kind: "directory", path: "/repo/better-projects" }, background: true },
    { source: { kind: "directory", path: "/repo/better-projects" }, internal: true },
    { source: { kind: "directory", path: "/repo/better-projects" }, agent: { background: true } },
    { source: { kind: "directory", path: "/repo/better-projects" }, agent: { internal: true } },
    { source: { kind: "directory", path: "/repo/better-projects" }, callerAgentId: "agt_1" },
    { source: { kind: "directory", path: "/repo/better-projects" }, agent: { callerAgentId: "agt_1" } },
  ]) {
    expect(await coordinator.prepareCreate(skipped as PluginHookRequests["workspace.create.before"], paseo)).toBeUndefined();
  }
  coordinator.stop();
});

test("prefixWorkspaceTitle applies a normalized prefix idempotently", () => {
  expect(prefixWorkspaceTitle("Fix auth", "PBP")).toEqual("PBP - Fix auth");
  expect(prefixWorkspaceTitle("PBP - Fix auth", "PBP")).toEqual("PBP - Fix auth");
  expect(prefixWorkspaceTitle("  Fix   auth ", " PBP ")).toEqual("PBP - Fix auth");
  expect(prefixWorkspaceTitle("Fix auth", "   ")).toEqual("Fix auth");
});

test("planWorkspacePrefixSync handles untitled, adoption, key change, clear, and degenerate titles", () => {
  // Untitled: never sets title, only syncs metadata.
  expect(planWorkspacePrefixSync({ title: null, metadata: {} }, "PBP")).toEqual({ nextMetadata: "PBP" });
  expect(planWorkspacePrefixSync({ title: null, metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, "PBP")).toEqual({});
  expect(planWorkspacePrefixSync({ title: null, metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, null)).toEqual({ nextMetadata: null });
  expect(planWorkspacePrefixSync({ title: null, metadata: {} }, null)).toEqual({});

  // First key applied to plain title, and adoption of already-prefixed title.
  expect(planWorkspacePrefixSync({ title: "Fix auth", metadata: {} }, "PBP")).toEqual({
    nextTitle: "PBP - Fix auth",
    nextMetadata: "PBP",
  });
  expect(planWorkspacePrefixSync({ title: "PBP - Fix auth", metadata: {} }, "PBP")).toEqual({
    nextMetadata: "PBP",
  });

  // Key changed OLD -> NEW strips OLD once and applies NEW.
  expect(planWorkspacePrefixSync({ title: "PBP - Fix auth", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, "BP")).toEqual({
    nextTitle: "BP - Fix auth",
    nextMetadata: "BP",
  });

  // Key cleared removes OLD prefix and clears metadata.
  expect(planWorkspacePrefixSync({ title: "PBP - Fix auth", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, "")).toEqual({
    nextTitle: "Fix auth",
    nextMetadata: null,
  });

  // Degenerate title matching bare separator is neither doubled nor stripped to empty.
  expect(planWorkspacePrefixSync({ title: "PBP - ", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, "PBP")).toEqual({});
  expect(planWorkspacePrefixSync({ title: "PBP - ", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }, null)).toEqual({
    nextMetadata: null,
  });
});

test("retries a failed metadata write after a key change without double-prefixing", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "BP" } }) });
  host.putWorkspace(makeWorkspace({ id: "ws", title: "PBP - Fix auth", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }));
  host.failNextMetadata = true;
  const errors: unknown[] = [];
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter, (e) => errors.push(e));
  await coordinator.start(host.paseo());
  await coordinator.flush();
  coordinator.stop();
  expect(errors).toEqual([new Error("metadata write failed")]);
  expect(host.calls).toEqual([
    ["title", "ws", "BP - Fix auth"],
    ["meta", "ws", { [WORKSPACE_PREFIX_KEY]: "BP" }],
    ["meta", "ws", { [WORKSPACE_PREFIX_KEY]: "BP" }],
  ]);
  expect(host.workspaces.get("ws")?.metadata?.[WORKSPACE_PREFIX_KEY]).toBe("BP");
});

test("a malformed runtime plan never reaches Paseo", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  host.putWorkspace(makeWorkspace({ id: "ws", title: "First" }));
  host.adapter.invoke.mockResolvedValueOnce({ nextTitle: "PBP - First", nextMetadata: 42 });
  const errors: unknown[] = [];
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), host.adapter, (e) => errors.push(e));
  await coordinator.start(host.paseo());
  await coordinator.flush();
  coordinator.stop();
  expect(errors).toHaveLength(1);
  expect(host.calls).toEqual([]);
});
