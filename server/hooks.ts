import type { PluginHookContext, PluginHookRequests, PluginSessionOpenRequest } from "@getpaseo/plugin/server";
import { type EffectiveDefaults, resolveDefaults } from "../shared/defaults";
import type { Organization } from "../shared/model";

type WorkspaceList = (options: { filter: { idPrefix: string } }) => Promise<{ entries: { id: string; projectId: string | null }[] }>;
export async function workspaceDefaults(
  org: Organization,
  workspaceId: string,
  list: WorkspaceList,
): Promise<EffectiveDefaults | undefined> {
  const { entries } = await list({ filter: { idPrefix: workspaceId } });
  const project = entries.find((entry) => entry.id === workspaceId)?.projectId;
  return project ? resolveDefaults(org, `p:${project}`) : undefined;
}

type Config = PluginHookRequests["agent.create.before"]["config"];
type Creation = PluginHookRequests["agent.create.before"];

// Only Multi Account can decide whether a slot is enabled or a handoff takes priority.
export function withAccount(request: Creation, account: EffectiveDefaults["account"]): Creation {
  if (!account || request.config.internal || request.config.provider.split("/")[0] !== account.provider) return request;
  return { ...request, metadata: { ...request.metadata, "paseo-better-projects.account": account } };
}
type PaseoProviderSnapshotResult = Awaited<ReturnType<PluginHookContext["paseo"]["providers"]["snapshot"]>>;
type Preferences = Pick<EffectiveDefaults, "provider" | "model" | "reasoning">;

export async function resolveCreationConfig(
  config: Config,
  defaults: Preferences,
  providers: Pick<PluginHookContext["paseo"]["providers"], "snapshot" | "waitForReady">,
): Promise<Config> {
  const { cwd } = config;
  let snapshot = await providers.snapshot({ cwd });
  const target = snapshot.entries.find((entry) => entry.provider === (defaults.provider ?? config.provider));
  if (target?.enabled && target.status === "loading") {
    // waitForReady also waits for unrelated providers. Recheck our target on timeout.
    snapshot = await providers.waitForReady({ cwd, timeoutMs: 2000 }).catch(() => providers.snapshot({ cwd }));
  }
  return creationConfig(config, defaults, snapshot.entries);
}

export function creationConfig(config: Config, defaults: Preferences, providers: PaseoProviderSnapshotResult["entries"]): Config {
  const provider = providers.find((entry) => entry.provider === (defaults.provider ?? config.provider));
  if (!provider?.enabled || provider.status !== "ready") return config;
  const next = { ...config };
  // Paseo always supplies a provider, even for an automatic selection.
  if (provider.provider !== config.provider) {
    if (config.modeId || Object.keys(config.providerOptions ?? {}).length || Object.keys(config.featureValues ?? {}).length) return config;
    next.provider = provider.provider;
    delete next.model;
    delete next.thinkingOptionId;
  }
  const id = next.model ?? defaults.model;
  const model = provider.models?.find(
    (entry) => entry.isSelectable !== false && (id ? entry.id === id || entry.aliases?.includes(id) : entry.isDefault),
  );
  if (model) {
    if (!next.model && defaults.model) next.model = model.id;
    const choice = defaults.reasoning;
    if (!next.thinkingOptionId && choice && model.thinkingOptions?.some((option) => option.id === choice)) {
      next.thinkingOptionId = choice;
    }
  }
  return next;
}

export async function openInstructions(
  request: PluginSessionOpenRequest,
  read: () => Promise<Pick<EffectiveDefaults, "prompt"> | undefined>,
): Promise<PluginSessionOpenRequest | undefined> {
  if (request.purpose !== "interactive" || request.background || !request.capabilities.appendSystemPrompt) return;
  const prompt = (await read())?.prompt;
  if (!prompt) return;
  return { ...request, appendSystemPrompt: [...(request.appendSystemPrompt ?? []), prompt] };
}
