import type { PluginAgentSnapshot, PluginProjectSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { Organization } from "../shared/model";
import { children } from "../shared/tree";
import { type Agent, groupActivity, needsInput, type Workspace } from "./attention";

type AgentActivity = Agent & Pick<PluginAgentSnapshot, "status" | "lastActivityAt">;
type WorkspaceActivity = Workspace & Pick<PluginWorkspaceSnapshot, "projectId" | "pinnedAt" | "lastPromptAt" | "createdAt">;
export function buildLibrary(
  hostId: string,
  org: Organization,
  allProjects: readonly PluginProjectSnapshot[],
  workspaces: readonly WorkspaceActivity[],
  agents: readonly AgentActivity[],
  awfVersions?: ReadonlyMap<string, string | null> | null,
) {
  const stats = new Map<string, { running: number; waiting: number; recent: number; pinned: boolean; count: number }>();
  const { teams } = groupActivity(
    workspaces.filter((ws) => ws.hostId === hostId && ws.projectId),
    agents.filter((a) => a.hostId === hostId),
  );
  for (const { workspace: ws, agents: team, pending } of teams) {
    const item = `p:${ws.projectId}`;
    const entry = stats.get(item) ?? { running: 0, waiting: 0, recent: 0, pinned: false, count: 0 };
    entry.count++;
    entry.pinned ||= !!ws.pinnedAt;
    entry.recent = Math.max(
      entry.recent,
      Date.parse(ws.lastPromptAt ?? ws.createdAt ?? "") || 0,
      ...team.map((a) => Date.parse(a.lastActivityAt) || 0),
    );
    entry.waiting += pending.length;
    entry.running +=
      team.filter((a) => a.status === "running" && !needsInput(a)).length || Number(ws.indicator === "running" && !pending.length);
    stats.set(item, entry);
  }
  const lookup = new Map(allProjects.filter((p) => p.hostId === hostId).map((p) => [`p:${p.ref.id}`, p]));
  const projects = Array.from(lookup, ([item, p]) => ({ id: p.ref.id, name: p.displayName, ...stats.get(item) }));
  const cache = new Map<string, string[]>();
  function members(parent: string) {
    let list = cache.get(parent);
    if (!list) {
      list = children(org, projects, parent);
      cache.set(parent, list);
    }
    return list;
  }
  function hidden(item: string) {
    return item.startsWith("p:") && !!org.projects[item.slice(2)]?.hidden;
  }
  function activity(item: string, sidebar: boolean): { running: number; waiting: number; count: number; recent: number } {
    const empty = { running: 0, waiting: 0, count: 0, recent: 0 };
    if (item.startsWith("p:")) return sidebar && hidden(item) ? empty : (stats.get(item) ?? empty);
    for (const child of members(item)) {
      const childStats = activity(child, sidebar);
      empty.running += childStats.running;
      empty.waiting += childStats.waiting;
      empty.count += childStats.count;
      empty.recent = Math.max(empty.recent, childStats.recent);
    }
    return empty;
  }
  function name(item: string) {
    return item ? (lookup.get(item)?.displayName ?? org.folders[item.slice(2)]?.name ?? item) : "All projects";
  }
  function search(query: string, adoptersOnly = false) {
    if (!query && !adoptersOnly) return null;
    const term = query.toLowerCase();
    const items = new Set<string>();
    let count = 0;
    function visit(item: string, includeAll: boolean) {
      const p = lookup.get(item);
      const match = includeAll || name(item).toLowerCase().includes(term);
      if (p) {
        if (adoptersOnly && !awfVersions?.get(p.ref.id)) return;
        if (!match && !p.rootPath.toLowerCase().includes(term) && !org.projects[p.ref.id]?.key?.toLowerCase().includes(term)) return;
        count++;
      } else {
        const before = items.size;
        for (const child of members(item)) visit(child, match);
        if ((!match || adoptersOnly) && items.size === before) return;
      }
      items.add(item);
    }
    for (const item of members("")) visit(item, false);
    return { items, count };
  }
  return { hostId, org, projects, lookup, name, activity, search, members, hidden, awfVersions };
}
export type Library = ReturnType<typeof buildLibrary>;
export function visibleItems(lib: Library, parent: string, sidebar: boolean) {
  return lib.members(parent).filter((item) => !sidebar || !lib.hidden(item));
}
