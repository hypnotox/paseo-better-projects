import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

const optionalText = z.string().optional();
const profile = z.object({
  name: z.string().min(1),
  provider: optionalText,
  account: z.object({ provider: z.string().min(1), id: z.string().regex(/^[1-9][0-9]*$/) }).optional(),
  model: optionalText,
  reasoning: optionalText,
  prompt: optionalText,
});
const template = z.object({ name: z.string().min(1), prompt: z.string() });
const defaults = profile.omit({ name: true }).extend({ inherit: z.boolean().optional(), profile: optionalText, template: optionalText });
const ordering = z.object({ sort: z.enum(["name", "recent", "manual", "pinned"]).optional(), order: z.array(z.string()).optional() });
const membership = { parent: optionalText, defaults: defaults.optional() };
const folder = ordering.extend({ ...membership, name: z.string().min(1) });
const project = ordering.extend({
  ...membership,
  key: optionalText,
  favorite: z.boolean().optional(),
  hidden: z.boolean().optional(),
  icon: optionalText,
  color: optionalText,
});

export type Profile = z.infer<typeof profile>;
export type Template = z.infer<typeof template>;
export type Defaults = z.infer<typeof defaults>;
export type Ordering = z.infer<typeof ordering>;
export type SortMode = NonNullable<Ordering["sort"]>;
export type Folder = z.infer<typeof folder>;
export type ProjectOptions = z.infer<typeof project>;

type Nodes = { projects: Record<string, ProjectOptions>; folders: Record<string, Folder> };

export function treeNode(org: Nodes, item: string): Folder | ProjectOptions | undefined {
  const entries = item.startsWith("p:") ? org.projects : item.startsWith("f:") ? org.folders : undefined;
  const id = item.slice(2);
  return entries && id && Object.hasOwn(entries, id) ? entries[id] : undefined;
}

const organization = z
  .object({
    root: ordering.default({}),
    projects: z.record(z.string(), project).default({}),
    folders: z.record(z.string(), folder).default({}),
    profiles: z.record(z.string(), profile).default({}),
    templates: z.record(z.string(), template).default({}),
  })
  .refine(({ projects, folders }) => {
    const checked = new Set<string>();
    for (const entry of [...Object.values(folders), ...Object.values(projects)]) {
      const path = new Set<string>();
      let id = entry.parent;
      while (id && !checked.has(id)) {
        const node = treeNode({ projects, folders }, id);
        if (!node || path.has(id)) return false;
        path.add(id);
        id = node.parent;
      }
      for (const ancestor of path) checked.add(ancestor);
    }
    return true;
  }, "Projects and folders must form a tree");

export type Organization = z.infer<typeof organization>;
export const organizationSettings = defineSettings({ id: "organization", scope: "host", version: 1, schema: organization });
export const deviceSettings = defineSettings({
  id: "presentation",
  scope: "device",
  version: 1,
  schema: z.object({
    expanded: z.record(z.string(), z.boolean()).default({}),
    dense: z.boolean().default(false),
    showKeys: z.boolean().default(true),
  }),
});

// A sidebar can be provided by a different installation on the same device.
// Share just its presentation data, never profiles, templates or prompts.
export const sharedTree = z.object({
  root: ordering.default({}),
  folders: z.record(z.string(), folder.omit({ defaults: true })).default({}),
  projects: z.record(z.string(), project.omit({ defaults: true })).default({}),
});
