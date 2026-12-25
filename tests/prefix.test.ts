import type { PluginHookRequests, PluginSettingsState } from "@getpaseo/plugin/server";
import { WORKSPACE_PREFIX_KEY } from "paseo-plugin-core";
import type { PaseoApi, PaseoWorkspace, PaseoWorkspaceUpdate } from "paseo-plugin-core/sdk";
import { expect, test } from "vitest";
import { WorkspacePrefixCoordinator } from "../server/prefix";
import { type Organization, organizationSettings } from "../shared/model";

type SettingsState = PluginSettingsState<typeof organizationSettings.schema>;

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

test("prefixes active titled workspaces, preserves untitled ones for auto-titling, and skips background/internal/archiving", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  host.putWorkspace(makeWorkspace({ id: "titled", title: "Fix sidebar" }));
  host.putWorkspace(makeWorkspace({ id: "untitled", title: null }));
  host.putWorkspace(makeWorkspace({ id: "bg", title: "Background", background: true }));
  host.putWorkspace(makeWorkspace({ id: "internal", title: "Internal", internal: true }));
  host.putWorkspace(makeWorkspace({ id: "archiving", title: "Archiving", archivingAt: "2026-12-25T00:00:00Z" }));

  const errors: unknown[] = [];
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), (e) => errors.push(e));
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

test("reconciles key changes, key removals, manual renames, and pauses when settings become invalid", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  host.putWorkspace(makeWorkspace({ id: "w1", title: "PBP - Design", metadata: { [WORKSPACE_PREFIX_KEY]: "PBP" } }));

  const coordinator = new WorkspacePrefixCoordinator(host.settings(), () => {});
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
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), (e) => errors.push(e));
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

  const coordinator = new WorkspacePrefixCoordinator(host.settings(), () => {});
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

  const coordinator = new WorkspacePrefixCoordinator(host.settings(), () => {});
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
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), (e) => errors.push(e));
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
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), (e) => errors.push(e));
  await coordinator.start(host.paseo());
  await coordinator.flush();

  expect(host.calls.filter(([kind]) => kind === "title")).toHaveLength(5);
  expect(errors.some((e) => e instanceof Error && /did not converge/.test(e.message))).toBe(true);
  coordinator.stop();
});

test("workspace.create.before tags metadata and prefixes explicit titles without touching untitled or background requests", async () => {
  const host = new FakeHost({ status: "ready", revision: "1", values: makeOrg({ prj_1: { key: "PBP" } }) });
  const coordinator = new WorkspacePrefixCoordinator(host.settings(), () => {});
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
