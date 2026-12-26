import { useSyncExternalStore } from "react";

// Multi Account publishes enabled slots only. Either client may load first.
type Choice = { provider: string; id: string; label: string };
const key = Symbol.for("paseo.better-projects.accounts.v1");
const scope: typeof globalThis & {
  [key]?: {
    accounts: Map<string, readonly Choice[]>;
    projects: Map<string, symbol>;
    listeners: Set<() => void>;
  };
} = globalThis;
scope[key] ??= { accounts: new Map(), projects: new Map(), listeners: new Set() };
const directory = scope[key];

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
