import type { SubscriptionEvent } from "@getpaseo/plugin";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { PROJECT_TREE_KEY, type ProjectTreeDirectory } from "paseo-plugin-core/contracts/better-projects";
import { type Organization, organizationSettings } from "../shared/model";
import { watchTree } from "../shared/rpc";
import { registerProjects } from "./editor/accounts";

// Each host loads its own copy of this module. Only the currently selected
// installation renders the list, but all installed clients can contribute to it.
// Keep this directory device-local, without persisting or relaying data to peers.
type PeerTree = { org: Organization | undefined; unavailable: boolean; loadAwf?: unknown };

function directory() {
  const listeners = new Set<() => void>();
  let hosts = new Map<string, PeerTree>();
  function notify() {
    for (const listener of listeners) listener();
  }
  return {
    read: () => hosts,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    // Older v1 clients can still exchange their loader when this bundle initializes the directory.
    register(loadAwf?: unknown) {
      let current: string | undefined;
      let owned: PeerTree | undefined;
      let closed = false;
      function clear() {
        if (current && hosts.get(current) === owned) {
          hosts = new Map(hosts);
          hosts.delete(current);
          notify();
        }
      }
      return {
        update(id: string, tree: SubscriptionEvent<typeof watchTree>["tree"]) {
          if (closed) return;
          const parsed = organizationSettings.schema.safeParse(tree);
          if (id !== current) clear();
          current = id;
          owned = { org: parsed.success ? parsed.data : hosts.get(id)?.org, unavailable: !parsed.success, loadAwf };
          hosts = new Map(hosts).set(id, owned);
          notify();
        },
        close() {
          closed = true;
          clear();
        },
      };
    },
  };
}
const scope: typeof globalThis & { [PROJECT_TREE_KEY]?: ReturnType<typeof directory> } = globalThis;
scope[PROJECT_TREE_KEY] ??= directory();
export const hostDirectory = scope[PROJECT_TREE_KEY] satisfies ProjectTreeDirectory;
export function publishTree(client: PluginClientContext) {
  const entry = hostDirectory.register();
  let host: string | undefined;
  let unregister: (() => void) | undefined;
  const close = () => {
    unregister?.();
    entry.close();
  };
  const subscription = client.subscribe(
    watchTree,
    {},
    ({ serverId, tree }) => {
      if (host !== serverId) {
        unregister?.();
        host = serverId;
        unregister = registerProjects(serverId);
      }
      entry.update(serverId, tree);
    },
    { onClosed: close },
  );
  void subscription.ready.catch(close);
  return () => {
    close();
    subscription();
  };
}
