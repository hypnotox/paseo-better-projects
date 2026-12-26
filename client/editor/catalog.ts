import type { PluginPaseoApi } from "@getpaseo/plugin/client";
import type { Defaults } from "../../shared/model";

export type Catalog = Awaited<ReturnType<PluginPaseoApi["providers"]["snapshot"]>>["entries"];
type Context = Pick<Defaults, "provider" | "model">;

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
