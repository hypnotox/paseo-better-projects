import type { PaseoProviderSnapshotResult } from "@getpaseo/client";
import { expect, test, vi } from "vitest";
import { resolveCreationConfig } from "../server/hooks";

const config = { cwd: "/example", provider: "current" };
const target = { provider: "preferred" };
const loading: PaseoProviderSnapshotResult = {
  requestId: "test",
  generatedAt: new Date().toISOString(),
  cwd: config.cwd,
  entries: [{ provider: "preferred", enabled: true, status: "loading" }],
};
const ready: PaseoProviderSnapshotResult = {
  ...loading,
  entries: [{ provider: "preferred", enabled: true, status: "ready" }],
};

test("a cold workspace waits briefly for the selected provider", async () => {
  const waitForReady = vi.fn(async () => ready);
  const api = { snapshot: async () => loading, waitForReady };
  await expect(resolveCreationConfig(config, target, api)).resolves.toMatchObject(target);
  expect(waitForReady).toHaveBeenCalledWith({ cwd: config.cwd, timeoutMs: expect.any(Number) });
});

test("unrelated providers cannot delay a ready target or prevent its use on timeout", async () => {
  const waitForReady = vi.fn(async () => {
    throw new Error("Other provider still loading");
  });
  const snapshot = vi.fn(async () => ready);
  await expect(resolveCreationConfig(config, target, { snapshot, waitForReady })).resolves.toMatchObject(target);
  expect(waitForReady).not.toHaveBeenCalled();
  snapshot.mockResolvedValueOnce(loading);
  await expect(resolveCreationConfig(config, target, { snapshot, waitForReady })).resolves.toMatchObject(target);
  expect(waitForReady).toHaveBeenCalledTimes(1);
  snapshot.mockResolvedValue(loading);
  await expect(resolveCreationConfig(config, target, { snapshot, waitForReady })).resolves.toEqual(config);
});
