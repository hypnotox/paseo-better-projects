import type { PluginAgentSnapshot, PluginProjectSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import {
  type AgentRef,
  type ProjectRef,
  useAgent,
  useAgents,
  useHosts,
  useProject,
  useProjects,
  useRpc,
  useSettings,
  useWorkspace,
  useWorkspaces,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { deviceSettings, organizationSettings } from "../shared/model";
import { identityRpc } from "../shared/rpc";
import { hostDirectory } from "./hosts";
import { buildLibrary } from "./library";

// Collection hooks subscribe to membership. Each member subscribes separately
// to snapshot changes so a rename or status update also reorders the tree.
interface ObserverProps<Ref, Snapshot> {
  entity: Ref;
  publish: (key: string, s: Snapshot | null) => void;
}
function usePublish<T>(key: string, snapshot: T | null, publish: (key: string, s: T | null) => void) {
  useLayoutEffect(() => {
    publish(key, snapshot);
  }, [key, snapshot, publish]);
  useLayoutEffect(() => () => publish(key, null), [key, publish]);
}
function Project({ entity, publish }: ObserverProps<ProjectRef, PluginProjectSnapshot>) {
  usePublish(entity.key, useProject(entity), publish);
  return null;
}
function Workspace({ entity, publish }: ObserverProps<WorkspaceRef, PluginWorkspaceSnapshot>) {
  usePublish(entity.key, useWorkspace(entity), publish);
  return null;
}
function Agent({ entity, publish }: ObserverProps<AgentRef, PluginAgentSnapshot>) {
  usePublish(entity.key, useAgent(entity), publish);
  return null;
}
function useCollection<T>() {
  const [entries, setEntries] = useState<T[]>([]);
  const publish = useMemo(() => {
    const values = new Map<string, T>();
    let scheduled = false;
    return (key: string, s: T | null) => {
      if (s === null) values.delete(key);
      else values.set(key, s);
      if (scheduled) return;
      scheduled = true;
      void Promise.resolve().then(() => {
        scheduled = false;
        setEntries([...values.values()]);
      });
    };
  }, []);
  return { entries, publish };
}
const empty = organizationSettings.schema.parse({});
export function Data({ children, selectedHost }: { children: (data: DataState) => ReactNode; selectedHost?: string }) {
  const projects = useProjects();
  const workspaces = useWorkspaces();
  const agents = useAgents({ where: (s) => !s.background });
  const p = useCollection<PluginProjectSnapshot>();
  const w = useCollection<PluginWorkspaceSnapshot>();
  const a = useCollection<PluginAgentSnapshot>();
  const settings = useSettings(organizationSettings);
  const device = useSettings(deviceSettings);
  const hosts = useHosts();
  const peers = useSyncExternalStore(hostDirectory.subscribe, hostDirectory.read);
  const identify = useRpc(identityRpc);
  const [identity, setIdentity] = useState("");
  const [identityError, setIdentityError] = useState("");
  useEffect(() => {
    let active = true;
    void identify({}).then(
      ({ serverId }) => {
        if (active) {
          setIdentity(serverId);
          setIdentityError("");
        }
      },
      (e) => {
        if (active) setIdentityError(String(e));
      },
    );
    return () => {
      active = false;
    };
  }, [identify]);
  const local = selectedHost ?? identity;
  const org = settings.status === "ready" ? settings.values : undefined;
  const libraries = useMemo(
    () =>
      [...hosts]
        .sort((a, b) => Number(b.serverId === local) - Number(a.serverId === local))
        .map((host) => ({
          host,
          unavailable: host.serverId !== local && !!peers.get(host.serverId)?.unavailable,
          lib: buildLibrary(
            host.serverId,
            host.serverId === local && org ? org : (peers.get(host.serverId)?.org ?? empty),
            p.entries,
            w.entries,
            a.entries,
          ),
        })),
    [hosts, peers, local, org, p.entries, w.entries, a.entries],
  );
  return (
    <>
      {projects.map((entity) => (
        <Project key={entity.key} entity={entity} publish={p.publish} />
      ))}
      {workspaces.map((entity) => (
        <Workspace key={entity.key} entity={entity} publish={w.publish} />
      ))}
      {agents.map((entity) => (
        <Agent key={entity.key} entity={entity} publish={a.publish} />
      ))}
      {children({ libraries, local, identity, identityError, settings, device, agents: a.entries, workspaces: w.entries })}
    </>
  );
}
export interface DataState {
  libraries: { host: ReturnType<typeof useHosts>[number]; lib: ReturnType<typeof buildLibrary>; unavailable: boolean }[];
  local: string;
  identity: string;
  identityError: string;
  settings: ReturnType<typeof useSettings<typeof organizationSettings.schema>>;
  device: ReturnType<typeof useSettings<typeof deviceSettings.schema>>;
  agents: PluginAgentSnapshot[];
  workspaces: PluginWorkspaceSnapshot[];
}
