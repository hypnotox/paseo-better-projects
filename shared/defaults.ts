import { type Defaults, type Organization, treeNode } from "./model";

export interface DefaultsSource {
  item: string;
  profile?: string;
  template?: string;
}

const fields = ["provider", "model", "reasoning"] as const;
type Field = (typeof fields)[number];

export interface EffectiveDefaults extends Partial<Record<Field, string>> {
  account?: NonNullable<Defaults["account"]>;
  prompt: string;
  sources: Partial<Record<Field | "account", DefaultsSource>> & { prompt: DefaultsSource[] };
}

export function resolveDefaults(
  org: Organization,
  target: string,
  scope: "effective" | "beforeOverrides" = "effective",
): EffectiveDefaults {
  let item = target;
  const path: { item: string; defaults: Defaults }[] = [];
  while (item) {
    const node = treeNode(org, item);
    if (!node) break;
    if (node.defaults) path.push({ item, defaults: node.defaults });
    if (node.defaults?.inherit === false) break;
    item = node.parent ?? "";
  }
  const result: EffectiveDefaults = { prompt: "", sources: { prompt: [] } };
  const prompts: string[] = [];
  const accounts = new Map<string, { account: NonNullable<Defaults["account"]>; source: DefaultsSource }>();
  function apply(settings: Defaults | undefined, source: DefaultsSource): void {
    if (!settings) return;
    if (settings.account) accounts.set(settings.account.provider, { account: settings.account, source });
    for (const field of fields) {
      const value = settings[field]?.trim();
      if (value) {
        result[field] = value;
        result.sources[field] = source;
      }
    }
    const prompt = settings.prompt?.trim();
    if (prompt) {
      prompts.push(prompt);
      result.sources.prompt.push(source);
    }
  }
  for (const { item, defaults } of path.reverse()) {
    const { profile, template } = defaults;
    if (profile) apply(org.profiles[profile], { item, profile });
    if (template) apply(org.templates[template], { item, template });
    if (item !== target || scope === "effective") apply(defaults, { item });
  }
  const selection = result.provider && accounts.get(result.provider);
  if (selection) {
    result.account = selection.account;
    result.sources.account = selection.source;
  }
  result.prompt = prompts.join("\n\n");
  return result;
}

/** Ignore source-only changes when deciding whether to show a move warning. */
export function changedDefaults(previous: Organization, next: Organization): string[] {
  const items = new Set<string>();
  for (const org of [previous, next]) {
    for (const id of Object.keys(org.projects)) items.add(`p:${id}`);
    for (const id of Object.keys(org.folders)) items.add(`f:${id}`);
  }
  const changed: string[] = [];
  for (const item of items) {
    const before = resolveDefaults(previous, item);
    const after = resolveDefaults(next, item);
    if (
      before.prompt !== after.prompt ||
      before.account?.id !== after.account?.id ||
      fields.some((field) => before[field] !== after[field])
    )
      changed.push(item);
  }
  return changed;
}
