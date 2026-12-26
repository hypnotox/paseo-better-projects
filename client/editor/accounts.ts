import { useSyncExternalStore } from "react";
import { resolveDefaults } from "../../shared/defaults";
import type { Organization } from "../../shared/model";

// Multi Account publishes enabled slots only. Either client may load first.
type Choice = { provider: string; id: string; label: string };
const key = Symbol.for("paseo.better-projects.accounts.v1");
const scope: typeof globalThis & {
  [key]?: {
    accounts: Map<string, readonly Choice[]>;
    projects: Map<string, symbol>;
    previews?: Map<symbol, { host: string; ready: boolean; provider?: string; id?: string }>;
    listeners: Set<() => void>;
  };
} = globalThis;
scope[key] ??= { accounts: new Map(), projects: new Map(), listeners: new Set() };
const directory = scope[key];

// Each mounted New workspace form owns one entry, including while its settings load.
export function publishPreview(host: string, org: Organization | undefined, project: string | undefined) {
  directory.previews ??= new Map();
  const previews = directory.previews;
  const owner = Symbol();
  const defaults = org && project ? resolveDefaults(org, `p:${project}`) : undefined;
  previews.set(owner, {
    host,
    ready: !!org,
    ...(defaults?.provider && { provider: defaults.provider }),
    ...(defaults?.account && { id: defaults.account.id }),
  });
  for (const notify of directory.listeners) notify();
  return () => {
    previews.delete(owner);
    for (const notify of directory.listeners) notify();
  };
}

export function registerProjects(host: string) {
  const owner = Symbol();
  directory.projects.set(host, owner);
  for (const notify of directory.listeners) notify();
  return () => {
    if (directory.projects.get(host) !== owner) return;
    directory.projects.delete(host);
    for (const notify of directory.listeners) notify();
  };
}

export function subscribeAccounts(listener: () => void) {
  directory.listeners.add(listener);
  return () => {
    directory.listeners.delete(listener);
  };
}

export function accountOptions(host: string, provider: string | undefined) {
  return (directory.accounts.get(host) ?? [])
    .filter((choice) => choice.provider === provider)
    .map(({ id, label }) => ({ value: id, label: label === `Account ${id}` ? label : `${label} (#${id})` }));
}

export function useAccountOptions(host: string, provider: string | undefined) {
  useSyncExternalStore(subscribeAccounts, () => directory.accounts.get(host));
  return accountOptions(host, provider);
}
