import type { PluginHookRequests, PluginSettings, PluginSettingsState } from "@getpaseo/plugin/server";
import {
  normalizeWorkspaceText,
  PLAN_WORKSPACE_PREFIX,
  readWorkspaceTopic,
  WORKSPACE_PREFIX_KEY,
  type WorkspacePrefixPlan,
} from "paseo-plugin-core/contracts/better-projects";
import { type Adapter, invokeOperation } from "paseo-plugin-core/runtime";
import type { PaseoApi, PaseoWorkspace, PaseoWorkspaceHandle, PaseoWorkspaceUpdate } from "paseo-plugin-core/sdk";
import { WorkspaceFeed } from "paseo-plugin-core/workspaces";
import type { Organization, organizationSettings } from "../shared/model";
import { planWorkspacePrefixSync } from "../shared/prefix";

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
const AUTO_NAME_WINDOW_MS = 60_000;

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
  readonly #adapter: Pick<Adapter, "invoke">;
  readonly #report: (error: unknown) => void;
  readonly #workspaces = new Map<string, TrackedWorkspace>();
  readonly #namingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #inFlight = new Map<string, Promise<void>>();
  readonly #dirty = new Set<string>();
  readonly #failedPlans = new Set<string>();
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

  constructor(
    settings: SettingsReader,
    adapter: Pick<Adapter, "invoke">,
    report: (error: unknown) => void = (error) => console.warn("Better Projects prefix sync:", error),
  ) {
    this.#settings = settings;
    this.#adapter = adapter;
    this.#report = report;
    this.#feed = new WorkspaceFeed([(update) => this.#onWorkspaceUpdate(update)], {
      reset: () => {
        this.#feedReady = false;
        this.#clearWorkspaces();
        this.#failedPlans.clear();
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
    if (this.#feedReady && this.#unsubSettings && this.#settingsLoaded) {
      // Re-enter the runtime on the next hook, never spin or replay a failed Paseo write.
      for (const id of this.#failedPlans) this.#schedule(id);
      return Promise.resolve();
    }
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
    this.#clearWorkspaces();
    this.#dirty.clear();
    this.#failedPlans.clear();
    this.#attempted.clear();
  }

  onWorkspaceArchived(workspaceId: string): void {
    this.#feed.invalidate(workspaceId);
    this.#forgetWorkspace(workspaceId);
  }

  #forgetWorkspace(workspaceId: string): void {
    this.#cancelNamingWait(workspaceId);
    this.#workspaces.delete(workspaceId);
    this.#dirty.delete(workspaceId);
    this.#failedPlans.delete(workspaceId);
    this.#attempted.delete(workspaceId);
  }

  #clearWorkspaces(): void {
    for (const id of this.#namingTimers.keys()) this.#cancelNamingWait(id);
    this.#workspaces.clear();
  }

  #cancelNamingWait(id: string): void {
    clearTimeout(this.#namingTimers.get(id));
    this.#namingTimers.delete(id);
  }

  // Paseo replaces its prompt excerpt only while the title still matches exactly.
  // A snapshot can catch the same race as a live upsert, even after reconnecting.
  #waitForAutoName(ws: PaseoWorkspace): void {
    if (!ws.title || !ws.createdAt || readWorkspaceTopic(ws).activePrefix !== null) return;
    const age = Math.max(0, Date.now() - Date.parse(ws.createdAt));
    if (!Number.isFinite(age) || age >= AUTO_NAME_WINDOW_MS) return;
    const timer = setTimeout(() => {
      this.#namingTimers.delete(ws.id);
      this.#schedule(ws.id);
    }, AUTO_NAME_WINDOW_MS - age);
    this.#namingTimers.set(ws.id, timer);
  }

  /** Wait for all in-flight per-workspace sync passes to settle. */
  async flush(): Promise<void> {
    while (this.#inFlight.size > 0) {
      await Promise.allSettled([...this.#inFlight.values()]);
    }
  }

  /**
   * Fail-open `workspace.create.before` hook: tags prefix metadata right at creation
   * and prefixes custom titles while preserving Paseo's first-prompt naming.
   */
  async prepareCreate(request: CreateWorkspaceRequest, paseo: PaseoApi): Promise<CreateWorkspaceRequest | undefined> {
    try {
      if (request.background || request.internal || request.agent?.background || request.agent?.internal) return undefined;
      if (request.callerAgentId && request.background === undefined) return undefined;
      if (request.agent?.callerAgentId && request.background === undefined && request.agent.background === undefined) return undefined;
      const settingsSeq = this.#settingsSeq;
      const org = await this.#currentOrg();
      if (!org) return undefined;
      const projectId = await this.#resolveCreateProjectId(request, paseo);
      if (!projectId) return undefined;
      const key = normalizeWorkspaceText(org.projects[projectId]?.key);
      if (!key) return undefined;

      // Paseo 0.22.4 treats even a supplied title as provisional if it matches
      // resolveFirstAgentPromptTitle (the first 60 characters of the first line).
      const firstLine = request.firstAgentContext?.prompt?.trimStart().split(/\r?\n/, 1)[0];
      const excerpt = normalizeWorkspaceText(firstLine)?.slice(0, 60).trimEnd();
      const title = request.title?.trim() === excerpt ? null : normalizeWorkspaceText(request.title);
      const plan = await this.#plan(paseo, title, null, key);
      if (this.#stopped || this.#settingsSeq !== settingsSeq || !plan.nextMetadata) return;
      const metadata = { ...request.metadata, [WORKSPACE_PREFIX_KEY]: plan.nextMetadata };
      return title === null ? { ...request, metadata } : { ...request, title: plan.nextTitle ?? title, metadata };
    } catch (error) {
      this.#report(error);
      return undefined;
    }
  }

  async #plan(paseo: PaseoApi, title: string | null, prefix: string | null, key: string | null): Promise<WorkspacePrefixPlan> {
    return invokeOperation(this.#adapter, paseo, PLAN_WORKSPACE_PREFIX, { title, prefix, key });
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
      this.#forgetWorkspace(update.id);
      return;
    }
    const tracked = toTrackedWorkspace(update.workspace);
    if (!tracked) {
      this.#forgetWorkspace(update.workspace.id);
      return;
    }
    const previous = this.#workspaces.get(tracked.id);
    if (sameTrackedWorkspace(previous, tracked)) return;
    if (!previous) this.#waitForAutoName(update.workspace);
    else if (previous.title !== tracked.title) this.#cancelNamingWait(tracked.id);
    this.#workspaces.set(tracked.id, tracked);
    // A converged echo can be superseded by another rename before the next queued pass.
    if (this.#org !== null && this.#attempted.has(tracked.id)) {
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
    this.#failedPlans.delete(workspaceId);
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
      if (!ws || this.#namingTimers.has(workspaceId)) break;

      const desiredKey = ws.projectId ? (org.projects[ws.projectId]?.key ?? null) : null;
      const stored = ws.metadata[WORKSPACE_PREFIX_KEY] ?? null;
      if (stored === null && desiredKey === null) {
        this.#attempted.delete(workspaceId);
        break;
      }
      let plan: WorkspacePrefixPlan;
      try {
        // A non-string metadata entry still needs clearing even though it cannot prefix a title.
        plan = await this.#plan(paseo, ws.title, stored === null || typeof stored === "string" ? stored : "", desiredKey);
      } catch (error) {
        if (this.#workspaces.get(workspaceId) === ws) this.#failedPlans.add(workspaceId);
        this.#report(error);
        break;
      }
      if (this.#org !== org || this.#workspaces.get(workspaceId) !== ws || !this.#feedReady) break;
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
        await applyWorkspacePrefixPlan(paseo.workspaces.ref(workspaceId), plan);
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

// Keep the old prefix available for recovery until the title write succeeds.
async function applyWorkspacePrefixPlan(handle: PaseoWorkspaceHandle, plan: WorkspacePrefixPlan): Promise<void> {
  if (plan.nextTitle !== undefined) await handle.setTitle(plan.nextTitle);
  if (plan.nextMetadata !== undefined) await handle.setMetadata({ [WORKSPACE_PREFIX_KEY]: plan.nextMetadata });
}
