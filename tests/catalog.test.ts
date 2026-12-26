import type { PaseoProviderSnapshotResult } from "@getpaseo/client";
import { expect, test } from "vitest";
import { catalogChoices, selectDefault } from "../client/editor/catalog";

const entries: PaseoProviderSnapshotResult["entries"] = [
  { provider: "off", enabled: false, status: "ready" },
  {
    provider: "codex",
    label: "Codex",
    enabled: true,
    status: "ready",
    models: [
      { provider: "codex", id: "a", label: "Alpha", isDefault: true, thinkingOptions: [{ id: "low", label: "Low" }] },
      { provider: "codex", id: "b", label: "Beta", aliases: ["alt"], thinkingOptions: [{ id: "high", label: "High" }] },
      { provider: "codex", id: "old", label: "Old", isSelectable: false },
    ],
  },
  { provider: "other", enabled: true, status: "ready", models: [{ provider: "other", id: "b", label: "Other" }] },
];

test("model and reasoning options follow the effective provider, including default models and aliases", () => {
  const choices = catalogChoices(entries, { provider: "codex" });
  expect(choices.provider.map((p) => p.value)).toEqual(["codex", "other"]);
  expect(choices.model.map((m) => m.value)).toEqual(["a", "b"]);
  expect(choices.reasoning).toEqual([{ value: "low", label: "Low" }]);
  expect(catalogChoices(entries, { provider: "codex", model: "alt" }).reasoning).toEqual([{ value: "high", label: "High" }]);
  expect(catalogChoices(entries, { provider: "codex", model: "missing" }).reasoning).toEqual([]);
  expect(catalogChoices(entries, { provider: "other", model: "b" }).reasoning).toEqual([]);
});

test("changing a provider or model clears its local dependents, keeping unrelated overrides", () => {
  const value = { prompt: "keep", model: "b", reasoning: "high", profile: "team" };
  expect(selectDefault(value, "provider", "other", { provider: "codex", model: "b" })).toEqual({
    provider: "other",
    prompt: "keep",
    profile: "team",
  });
  expect(selectDefault(value, "model", "a", { provider: "codex", model: "b" })).toEqual({ ...value, model: "a", reasoning: undefined });
  expect(selectDefault(value, "provider", "codex", { provider: "codex", model: "b" })).toEqual({ ...value, provider: "codex" });
});

test("returning to the same inherited provider or model keeps local choices", () => {
  const inherited = { provider: "codex", model: "b" };
  const value = { ...inherited, reasoning: "high", account: { provider: "codex", id: "2" } };
  expect(selectDefault(value, "provider", "", value, inherited)).toEqual({ ...value, provider: "" });
  expect(selectDefault(value, "model", "", value, inherited)).toEqual({ ...value, model: "" });
});
