import { normalizeWorkspaceText } from "paseo-plugin-core/contracts/better-projects";
import type { Defaults, Organization, Profile, ProjectOptions, Template } from "../../shared/model";

type Draft = Pick<Organization, "profiles" | "templates"> & { name: string; options: ProjectOptions };
export type Preset = Profile & { kind: "profile" | "template"; id?: string };

export function openDraft(org: Organization, item: string, name: string): Draft {
  const id = item.slice(2);
  const options = item.startsWith("f:") ? { defaults: org.folders[id]?.defaults } : { ...org.projects[id] };
  return { name, options, profiles: org.profiles, templates: org.templates };
}

function agentFields(input: Defaults): Defaults {
  const fields: Defaults = {};
  if (input.account) fields.account = input.account;
  for (const key of ["prompt", "provider", "model", "reasoning"] as const) {
    const text = input[key]?.trim();
    if (text) fields[key] = text;
  }
  return fields;
}

export function applyPreset(draft: Draft, preset: Preset): Draft {
  const { kind } = preset;
  const records = kind === "profile" ? draft.profiles : draft.templates;
  let index = 1;
  while (Object.hasOwn(records, kind + index)) index++;
  const id = preset.id ?? kind + index;
  const name = preset.name.trim();
  const defaults = { ...draft.options.defaults, [kind]: id };
  const next = { ...draft, options: { ...draft.options, defaults } };
  if (kind === "profile") {
    return { ...next, profiles: { ...draft.profiles, [id]: { name, ...agentFields(preset) } } };
  }
  const template: Template = { name, prompt: preset.prompt?.trim() ?? "" };
  return { ...next, templates: { ...draft.templates, [id]: template } };
}

export function editOrganization(org: Organization, item: string, draft: Draft): Organization {
  const { profiles, templates, options } = draft;
  const next = { ...org, profiles, templates };
  const id = item.slice(2);
  const input = options.defaults ?? {};
  const defaults = agentFields(input);
  if (input.inherit === false) defaults.inherit = false;
  if (input.profile) defaults.profile = input.profile;
  if (input.template) defaults.template = input.template;
  if (item.startsWith("f:")) {
    const folder = { ...org.folders[id], name: draft.name.trim() };
    delete folder.defaults;
    if (Object.keys(defaults).length) folder.defaults = defaults;
    return { ...next, folders: { ...org.folders, [id]: folder } };
  }
  // The host validates JSON before transport. Clearing a field must omit it.
  const project = { ...options };
  delete project.defaults;
  if (Object.keys(defaults).length) project.defaults = defaults;
  const key = normalizeWorkspaceText(project.key);
  if (key) project.key = key;
  else delete project.key;
  if (!project.icon) delete project.icon;
  if (!project.color) delete project.color;
  return { ...next, projects: { ...org.projects, [id]: project } };
}
