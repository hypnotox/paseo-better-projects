import type { PluginPaseoApi } from "@getpaseo/plugin/client";
import type { Defaults } from "../../shared/model";

type Snapshot = Awaited<ReturnType<PluginPaseoApi["providers"]["snapshot"]>>;
export type Catalog = Snapshot["entries"];
type Context = Pick<Defaults, "provider" | "model">;

// The app's wire client can return only the compact body. Models in it
// reference the snapshot's shared reasoning options by zero-based index.
export function catalogEntries({ entries, compactSnapshot }: Pick<Snapshot, "entries" | "compactSnapshot">): Catalog {
  if (entries.length || !compactSnapshot) return entries;
  return compactSnapshot.entries.map(({ models, ...entry }) => ({
    ...entry,
    models: models?.map(({ thinkingSet, ...model }) => ({
      ...model,
      provider: entry.provider,
      thinkingOptions: thinkingSet === undefined ? undefined : compactSnapshot.thinkingSets[thinkingSet]?.options,
    })),
  }));
}

// waitForReady inspects only expanded entries in Paseo 0.22.4. Re-read
// while discovery is pending, with a bounded wait and no overlapping reads.
export function watchCatalog(
  providers: Pick<PluginPaseoApi["providers"], "snapshot" | "refresh">,
  cwd: string | undefined,
  publish: (entries: Catalog | null, timedOut?: boolean) => void,
  refresh = false,
) {
  const options = cwd ? { cwd } : {};
  const delays = [250, 500, 1000, 1500, 1750];
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function read(force: boolean) {
    try {
      if (force) await providers.refresh(options);
      if (stopped) return;
      const snapshot = await providers.snapshot(options);
      if (stopped) return;
      const entries = catalogEntries(snapshot);
      const pending = entries.some((entry) => entry.enabled && entry.status === "loading");
      const missing = !entries.length && !snapshot.compactSnapshot && (snapshot.notModified || !!snapshot.snapshotHash);
      const delay = delays.shift();
      if (pending && delay === undefined) return publish(entries, true);
      if (!missing) publish(entries);
      if ((pending || missing) && delay !== undefined) timer = setTimeout(() => void read(false), delay);
      else if (missing) publish(null);
    } catch {
      if (!stopped) publish(null);
    }
  }
  void read(refresh);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export function catalogChoices(entries: Catalog, effective: Context) {
  const providers = entries.filter((entry) => entry.enabled && entry.status === "ready");
  const provider = providers.find((p) => p.provider === effective.provider);
  const models = provider?.models?.filter((m) => m.isSelectable !== false) ?? [];
  const id = effective.model;
  const model = models.find((m) => (id ? m.id === id || m.aliases?.includes(id) : m.isDefault));
  return {
    provider: providers.map((p) => ({ value: p.provider, label: p.label || p.provider })),
    model: models.map((m) => ({ value: m.id, label: m.label || m.id })),
    reasoning: (model?.thinkingOptions ?? []).map((o) => ({ value: o.id, label: o.label || o.id })),
  };
}

export function selectDefault<T extends Defaults>(
  value: T,
  field: keyof ReturnType<typeof catalogChoices>,
  id: string,
  effective: Context,
  inherited: Context = {},
): T {
  const next = { ...value, [field]: id };
  if (field === "provider" && (id || inherited.provider) !== effective.provider) {
    delete next.model;
    delete next.reasoning;
    delete next.account;
  }
  if (field === "model" && (id || inherited.model) !== effective.model) delete next.reasoning;
  return next;
}
