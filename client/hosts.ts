import type { RpcInput, RpcOutput, SubscriptionEvent } from "@getpaseo/plugin";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { type Organization, organizationSettings } from "../shared/model";
import { awfVersionsRpc, watchTree } from "../shared/rpc";

// Each host loads its own copy of this module. Only the currently selected
// installation renders the list, but all installed clients can contribute to it.
// Keep this directory device-local, without persisting or relaying data to peers.
export type LoadAwf = (input: RpcInput<typeof awfVersionsRpc>) => Promise<RpcOutput<typeof awfVersionsRpc>>;
type PeerTree = { org: Organization | undefined; unavailable: boolean; loadAwf: LoadAwf | undefined };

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
    register(loadAwf?: LoadAwf) {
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
const key = Symbol.for("paseo.better-projects.tree.v1");
const scope: typeof globalThis & { [key]?: ReturnType<typeof directory> } = globalThis;
scope[key] ??= directory();
export const hostDirectory = scope[key];
export function publishTree(client: PluginClientContext) {
  const entry = hostDirectory.register((input) => client.rpc(awfVersionsRpc, input));
  const subscription = client.subscribe(watchTree, {}, ({ serverId, tree }) => entry.update(serverId, tree), { onClosed: entry.close });
  void subscription.ready.catch(entry.close);
  return () => {
    entry.close();
    subscription();
  };
}
