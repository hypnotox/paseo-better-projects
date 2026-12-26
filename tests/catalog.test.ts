import type { PaseoProviderSnapshotResult } from "@getpaseo/client";
import { compactProviderSnapshot } from "@getpaseo/protocol/provider-snapshot-codec";
import { expect, test, vi } from "vitest";
import { catalogChoices, catalogEntries, selectDefault, watchCatalog } from "../client/editor/catalog";

const entries = [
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
] satisfies PaseoProviderSnapshotResult["entries"];

test("a cold compact catalog retries in the same project and stops after discovery", async () => {
  vi.useFakeTimers();
  try {
    const base = { requestId: "test", generatedAt: "now", entries: [] };
    const snapshot = vi
      .fn(async () => ({ ...base, compactSnapshot: compactProviderSnapshot(entries) }))
      .mockResolvedValueOnce({
        ...base,
        compactSnapshot: compactProviderSnapshot([{ provider: "codex", enabled: true, status: "loading" }]),
      });
    const publish = vi.fn();
    const providers = { snapshot, refresh: vi.fn() };
    const stop = watchCatalog(providers, "/sample", publish);
    await vi.runAllTimersAsync();
    expect(snapshot).toHaveBeenLastCalledWith({ cwd: "/sample" });
    expect(publish).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ provider: "codex", status: "ready" })]));
    stop();
    const closed = vi.fn();
    watchCatalog(providers, undefined, closed)();
    await vi.runAllTimersAsync();
    expect(closed).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test("Retry refreshes once, skips a bodyless reply and reports a timeout with ready choices intact", async () => {
  vi.useFakeTimers();
  try {
    const base = { requestId: "test", generatedAt: "now", entries: [] };
    const snapshot = vi
      .fn<() => Promise<PaseoProviderSnapshotResult>>()
      .mockResolvedValueOnce({ ...base, notModified: true })
      .mockResolvedValue({
        ...base,
        compactSnapshot: compactProviderSnapshot([...entries, { provider: "slow", enabled: true, status: "loading" }]),
      });
    const refresh = vi.fn();
    const publish = vi.fn();
    watchCatalog({ snapshot, refresh }, "/sample", publish, true);
    await vi.runAllTimersAsync();
    expect(refresh).toHaveBeenCalledExactlyOnceWith({ cwd: "/sample" });
    expect(publish).not.toHaveBeenCalledWith([]);
    expect(publish).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ provider: "codex" })]), true);
  } finally {
    vi.useRealTimers();
  }
});

test("Paseo wire snapshots expose the same choices as expanded snapshots, including thinking set zero", () => {
  const compact = { entries: [], compactSnapshot: compactProviderSnapshot(entries) };
  for (const model of ["a", "alt"]) {
    const selection = { provider: "codex", model };
    expect(catalogChoices(catalogEntries(compact), selection)).toEqual(catalogChoices(entries, selection));
  }
  expect(catalogEntries({ entries })).toEqual(entries);
});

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
