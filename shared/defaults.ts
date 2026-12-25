import type { Defaults, Organization } from "./model";

export interface DefaultsSource {
  item: string;
  profile?: string;
  template?: string;
}

const fields = ["provider", "model", "reasoning"] as const;
type Field = (typeof fields)[number];

export interface EffectiveDefaults extends Partial<Record<Field, string>> {
  prompt: string;
  sources: Partial<Record<Field, DefaultsSource>> & { prompt: DefaultsSource[] };
}

export function resolveDefaults(org: Organization, item: string): EffectiveDefaults {
  const path: { item: string; defaults: Defaults }[] = [];
  while (item) {
    const key = item.slice(2);
    const node = item.startsWith("p:") ? org.projects[key] : org.folders[key];
    if (!node) break;
    if (node.defaults) path.push({ item, defaults: node.defaults });
    if (node.defaults?.inherit === false) break;
    item = node.parent ?? "";
  }
  const result: EffectiveDefaults = { prompt: "", sources: { prompt: [] } };
  const prompts: string[] = [];
  function apply(settings: Defaults | undefined, source: DefaultsSource): void {
    if (!settings) return;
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
    apply(defaults, { item });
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
    if (before.prompt !== after.prompt || fields.some((field) => before[field] !== after[field])) changed.push(item);
  }
  return changed;
}
