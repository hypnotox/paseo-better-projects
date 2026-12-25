import type { PluginHookRequests, PluginSettings, PluginSettingsState } from "@getpaseo/plugin/server";
import { normalizeWorkspaceText, planWorkspacePrefixSync, prefixWorkspaceTitle, WORKSPACE_PREFIX_KEY } from "paseo-plugin-core";
import type { PaseoApi, PaseoWorkspace, PaseoWorkspaceUpdate } from "paseo-plugin-core/sdk";
import { syncWorkspacePrefix, WorkspaceFeed } from "paseo-plugin-core/workspaces";
import type { Organization, organizationSettings } from "../shared/model";

type OrganizationSettingsState = PluginSettingsState<typeof organizationSettings.schema>;
type SettingsReader = Pick<PluginSettings<typeof organizationSettings.schema>, "read" | "subscribe">;
type CreateWorkspaceRequest = PluginHookRequests["workspace.create.before"];

interface TrackedWorkspace {
  readonly id: string;
  readonly projectId: string | null;
  readonly title: string | null;
  readonly metadata: Readonly<Record<string, unknown>>;
}

const MAX_SYNC_PASSES = 5;

function toTrackedWorkspace(ws: PaseoWorkspace): TrackedWorkspace | null {
  if (ws.background || ws.internal || (ws.archivingAt !== null && ws.archivingAt !== undefined)) {
    return null;
  }
  return {
    id: ws.id,
    projectId: ws.projectId ?? null,
    title: ws.title ?? null,
    metadata: ws.metadata ?? {},
  };
}

function sameTrackedWorkspace(a: TrackedWorkspace | undefined, b: TrackedWorkspace): boolean {
  return (
    a !== undefined &&
    a.projectId === b.projectId &&
    a.title === b.title &&
    a.metadata[WORKSPACE_PREFIX_KEY] === b.metadata[WORKSPACE_PREFIX_KEY]
  );
}

/**
 * Reconciles active Paseo workspace titles and prefix metadata against
 * Better Projects' host project keys.
 */
export class WorkspacePrefixCoordinator {
  readonly #settings: SettingsReader;
  readonly #report: (error: unknown) => void;
  readonly #workspaces = new Map<string, TrackedWorkspace>();
  readonly #inFlight = new Map<string, Promise<void>>();
  readonly #dirty = new Set<string>();
  readonly #attempted = new Map<string, Set<string>>();
  readonly #feed: WorkspaceFeed;
  #paseo: PaseoApi | undefined;
  #org: Organization | null = null;
  #settingsSeq = 0;
  #settingsLoaded = false;
  #feedReady = false;
  #unsubSettings: (() => void) | undefined;
  #starting: Promise<void> | undefined;
  #stopped = false;

  constructor(settings: SettingsReader, report: (error: unknown) => void = (error) => console.warn("Better Projects prefix sync:", error)) {
    this.#settings = settings;
    this.#report = report;
    this.#feed = new WorkspaceFeed([(update) => this.#onWorkspaceUpdate(update)], {
      reset: () => {
        this.#feedReady = false;
        this.#workspaces.clear();
        this.#attempted.clear();
      },
      publish: () => {
        this.#feedReady = true;
        this.#reconcileAll();
      },
      disconnect: (error) => {
        this.#feedReady = false;
        this.#report(error);
      },
      report: (error) => {
        this.#report(error);
      },
    });
  }

  start(paseo: PaseoApi): Promise<void> {
    if (this.#stopped) return Promise.resolve();
    this.#paseo = paseo;
    if (this.#starting) return this.#starting;
    if (this.#feedReady && this.#unsubSettings && this.#settingsLoaded) return Promise.resolve();
    const run = this.#start(paseo).finally(() => {
      if (this.#starting === run) this.#starting = undefined;
    });
    this.#starting = run;
    return run;
  }

  async #start(paseo: PaseoApi): Promise<void> {
    if (!this.#unsubSettings) {
      this.#unsubSettings = this.#settings.subscribe((state) => {
        this.#settingsSeq++;
        this.#settingsLoaded = true;
        this.#applySettings(state);
      });
    }
    const seqBefore = this.#settingsSeq;
    const readInitial = !this.#settingsLoaded ? this.#settings.read() : Promise.resolve(undefined);
    const [initialSettings] = await Promise.all([readInitial, this.#feed.start(paseo)]);
    if (this.#stopped) return;
    if (initialSettings) {
      this.#settingsLoaded = true;
      if (this.#settingsSeq === seqBefore) {
        this.#applySettings(initialSettings);
        return;
      }
    }
    this.#reconcileAll();
  }

  stop(): void {
    this.#stopped = true;
    this.#feedReady = false;
    this.#settingsLoaded = false;
    this.#paseo = undefined;
    this.#org = null;
    this.#unsubSettings?.();
    this.#unsubSettings = undefined;
    this.#feed.stop();
    this.#workspaces.clear();
    this.#dirty.clear();
    this.#attempted.clear();
  }

  onWorkspaceArchived(workspaceId: string): void {
    this.#feed.invalidate(workspaceId);
    this.#workspaces.delete(workspaceId);
    this.#dirty.delete(workspaceId);
    this.#attempted.delete(workspaceId);
  }

  /** Wait for all in-flight per-workspace sync passes to settle. */
  async flush(): Promise<void> {
    while (this.#inFlight.size > 0) {
      await Promise.allSettled([...this.#inFlight.values()]);
    }
  }

  /**
   * Fail-open `workspace.create.before` hook: tags prefix metadata right at creation
   * and prefixes explicit non-empty titles while keeping untitled workspaces untitled.
   */
  async prepareCreate(request: CreateWorkspaceRequest, paseo: PaseoApi): Promise<CreateWorkspaceRequest | undefined> {
    try {
      if (request.background || request.internal || request.agent?.background || request.agent?.internal) return undefined;
      if (request.callerAgentId && request.background === undefined) return undefined;
      if (request.agent?.callerAgentId && request.background === undefined && request.agent.background === undefined) return undefined;
      const org = await this.#currentOrg();
      if (!org) return undefined;
      const projectId = await this.#resolveCreateProjectId(request, paseo);
      if (!projectId) return undefined;
      const key = normalizeWorkspaceText(org.projects[projectId]?.key);
      if (!key) return undefined;

      const metadata = { ...request.metadata, [WORKSPACE_PREFIX_KEY]: key };
      const title = normalizeWorkspaceText(request.title);
      if (title !== null) {
        return { ...request, title: prefixWorkspaceTitle(title, key), metadata };
      }
      return { ...request, metadata };
    } catch (error) {
      this.#report(error);
      return undefined;
    }
  }

  async #currentOrg(): Promise<Organization | null> {
    if (this.#org !== null) return this.#org;
    const state = await this.#settings.read();
    return state.status === "ready" ? state.values : null;
  }

  async #resolveCreateProjectId(request: CreateWorkspaceRequest, paseo: PaseoApi): Promise<string | null> {
    const { source } = request;
    if (source.kind === "directory" || source.kind === "worktree") {
      if (source.projectId) return source.projectId;
      const rootPath = source.kind === "directory" ? source.path : source.cwd;
      if (!rootPath) return null;
      const { projects } = await paseo.projects.list();
      return projects.find((entry) => entry.projectRootPath === rootPath)?.projectId ?? null;
    }
    return null;
  }

  #applySettings(state: OrganizationSettingsState): void {
    if (this.#stopped) return;
    if (state.status !== "ready") {
      this.#org = null;
      return;
    }
    this.#org = state.values;
    this.#reconcileAll();
  }

  #onWorkspaceUpdate(update: PaseoWorkspaceUpdate): void {
    if (this.#stopped) return;
    if (update.kind === "remove") {
      this.#workspaces.delete(update.id);
      this.#dirty.delete(update.id);
      this.#attempted.delete(update.id);
      return;
    }
    const tracked = toTrackedWorkspace(update.workspace);
    if (!tracked) {
      this.#workspaces.delete(update.workspace.id);
      this.#dirty.delete(update.workspace.id);
      this.#attempted.delete(update.workspace.id);
      return;
    }
    const previous = this.#workspaces.get(tracked.id);
    if (sameTrackedWorkspace(previous, tracked)) return;
    this.#workspaces.set(tracked.id, tracked);
    if (this.#org !== null) {
      const desiredKey = tracked.projectId ? (this.#org.projects[tracked.projectId]?.key ?? null) : null;
      const plan = planWorkspacePrefixSync(tracked, desiredKey);
      if (plan.nextTitle === undefined && plan.nextMetadata === undefined) {
        this.#attempted.delete(tracked.id);
      }
    }
    if (this.#feedReady && this.#org !== null) {
      this.#schedule(tracked.id);
    }
  }

  #reconcileAll(): void {
    if (this.#stopped || !this.#feedReady || this.#org === null) return;
    for (const workspaceId of this.#workspaces.keys()) {
      this.#schedule(workspaceId);
    }
  }

  #schedule(workspaceId: string): void {
    if (this.#inFlight.has(workspaceId)) {
      this.#dirty.add(workspaceId);
      return;
    }
    const run = Promise.resolve()
      .then(() => this.#runSyncLoop(workspaceId))
      .finally(() => {
        if (this.#inFlight.get(workspaceId) === run) this.#inFlight.delete(workspaceId);
        if (this.#dirty.delete(workspaceId) && !this.#stopped) this.#schedule(workspaceId);
      });
    this.#inFlight.set(workspaceId, run);
  }

  async #runSyncLoop(workspaceId: string): Promise<void> {
    for (let pass = 0; pass < MAX_SYNC_PASSES; pass++) {
      this.#dirty.delete(workspaceId);
      const paseo = this.#paseo;
      const org = this.#org;
      if (!paseo || !org || this.#stopped || !this.#feedReady) break;
      const ws = this.#workspaces.get(workspaceId);
      if (!ws) break;

      const desiredKey = ws.projectId ? (org.projects[ws.projectId]?.key ?? null) : null;
      const plan = planWorkspacePrefixSync(ws, desiredKey);
      if (plan.nextTitle === undefined && plan.nextMetadata === undefined) {
        this.#attempted.delete(workspaceId);
        break;
      }

      const signature = JSON.stringify([
        ws.title,
        ws.metadata[WORKSPACE_PREFIX_KEY] ?? null,
        plan.nextTitle ?? null,
        plan.nextMetadata ?? null,
      ]);
      let seen = this.#attempted.get(workspaceId);
      if (seen?.has(signature)) break;
      if (!seen) {
        seen = new Set();
        this.#attempted.set(workspaceId, seen);
      }
      seen.add(signature);

      try {
        await syncWorkspacePrefix(paseo.workspaces.ref(workspaceId), ws, desiredKey);
      } catch (error) {
        this.#report(error);
        break;
      }
      if (!this.#dirty.has(workspaceId)) break;
      if (pass === MAX_SYNC_PASSES - 1) {
        // Drop remaining dirty flag so an oscillating external update cannot bypass the pass cap.
        this.#dirty.delete(workspaceId);
        this.#report(new Error(`Workspace ${workspaceId} did not converge after ${MAX_SYNC_PASSES} prefix sync passes.`));
      }
    }
  }
}
