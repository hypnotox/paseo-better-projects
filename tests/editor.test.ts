import { settingsRpc } from "@getpaseo/plugin";
import { expect, test } from "vitest";
import { applyPreset, editOrganization, openDraft } from "../client/editor/draft";
import { organizationSettings } from "../shared/model";

const org = organizationSettings.schema.parse({
  folders: { team: { name: "Team", sort: "manual", order: ["p:web"], defaults: { provider: "codex" } } },
  projects: { web: { parent: "f:team", favorite: true, defaults: { reasoning: "high" } } },
  profiles: { review: { name: "Review", model: "reviewer" } },
});

test("editing a project keeps its folder and clears blank overrides for inheritance", () => {
  const draft = openDraft(org, "p:web", "Site");
  draft.options = { ...draft.options, key: " UI ", prefix: true, hidden: true, defaults: { reasoning: " ", prompt: " New instructions " } };
  const edited = editOrganization(org, "p:web", draft);
  expect(edited.projects.web).toEqual({
    parent: "f:team",
    favorite: true,
    key: "UI",
    prefix: true,
    hidden: true,
    defaults: { prompt: "New instructions" },
  });
  expect(org.projects.web?.defaults).toEqual({ reasoning: "high" });
});

test("a folder rename and opt-out preserve sorting, children and configured defaults", () => {
  const draft = openDraft(org, "f:team", "Team");
  draft.name = " Studio ";
  draft.options.defaults = { ...draft.options.defaults, inherit: false };
  const edited = editOrganization(org, "f:team", draft);
  expect(edited.folders.team).toEqual({
    name: "Studio",
    sort: "manual",
    order: ["p:web"],
    defaults: { provider: "codex", inherit: false },
  });
  expect(edited.projects).toEqual(org.projects);
});

test("new reusable settings are selected together and edits keep existing references stable", () => {
  const original = openDraft(org, "p:web", "Site");
  const withProfile = applyPreset(original, { kind: "profile", name: " Draft ", provider: " codex ", reasoning: "" });
  const withBoth = applyPreset(withProfile, { kind: "template", name: "Style", prompt: "Be concise." });
  const profile = withBoth.options.defaults?.profile ?? "";
  const template = withBoth.options.defaults?.template ?? "";
  expect(withBoth.profiles[profile]).toEqual({ name: "Draft", provider: "codex" });
  expect(withBoth.templates[template]).toEqual({ name: "Style", prompt: "Be concise." });
  const updated = applyPreset(withBoth, { kind: "profile", id: profile, name: "Write", prompt: "Draft first" });
  const saved = organizationSettings.schema.parse(editOrganization(org, "p:web", updated));
  expect(saved.projects.web?.defaults).toEqual({ profile, template, reasoning: "high" });
  expect(saved.profiles[profile]).toEqual({ name: "Write", prompt: "Draft first" });
  expect(saved.profiles.review).toEqual(org.profiles.review);
  expect(original.profiles).toEqual({ review: { name: "Review", model: "reviewer" } });
  expect(org.templates).toEqual({});
});

test("key-only edits and cleared overrides produce valid Paseo settings writes", () => {
  const write = settingsRpc(organizationSettings.id).write.input;
  for (const item of ["p:web", "f:team"]) {
    const draft = openDraft(org, item, "Test");
    draft.options = { key: "PBP", prefix: true, color: undefined, defaults: {} };
    const values = editOrganization(org, item, draft);
    expect(() => write.parse({ values, revision: "1" })).not.toThrow();
  }
});

test("returning to the Paseo icon removes the overrides from the saved project", () => {
  const org = organizationSettings.schema.parse({ projects: { example: { key: "PBP", icon: "Code", color: "#9062D9" } } });
  const draft = openDraft(org, "p:example", "Example");
  draft.options.icon = undefined;
  draft.options.color = undefined;
  const project = editOrganization(org, "p:example", draft).projects.example;
  expect(project).toStrictEqual({ key: "PBP" });
});
