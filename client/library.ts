import type { PluginAgentSnapshot, PluginProjectSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { Organization } from "../shared/model";
import { canMove, children, parentOf } from "../shared/tree";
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
  const parents = new Set([...Object.values(org.folders), ...Object.values(org.projects)].map((node) => node.parent));
  // Use stored siblings for placement and promote missing parents' children only for display.
  function nextSibling(item: string) {
    const siblings = children(org, projects, parentOf(org, item));
    return siblings[siblings.indexOf(item) + 1] ?? "";
  }
  const cache = new Map<string, string[]>();
  function members(parent: string): string[] {
    if (parent && !parents.has(parent)) return [];
    let list = cache.get(parent);
    if (!list) {
      list = children(org, projects, parent).flatMap((id) => (id.startsWith("p:") && !lookup.has(id) ? members(id) : [id]));
      cache.set(parent, list);
    }
    return list;
  }
  function hidden(item: string) {
    return item.startsWith("p:") && !!org.projects[item.slice(2)]?.hidden;
  }
  type Activity = { running: number; waiting: number; count: number; recent: number };
  const pageStats = new Map<string, Activity>();
  const sidebarStats = new Map<string, Activity>();
  function activity(item: string, sidebar: boolean): Activity {
    const totals = sidebar ? sidebarStats : pageStats;
    const cached = totals.get(item);
    if (cached) return cached;
    const own = sidebar && hidden(item) ? undefined : stats.get(item);
    const total = { running: 0, waiting: 0, count: 0, recent: 0, ...own };
    for (const child of members(item)) {
      const childStats = activity(child, sidebar);
      total.running += childStats.running;
      total.waiting += childStats.waiting;
      total.count += childStats.count;
      total.recent = Math.max(total.recent, childStats.recent);
    }
    totals.set(item, total);
    return total;
  }
  function name(item: string) {
    if (!item) return "All projects";
    if (item.startsWith("p:")) return lookup.get(item)?.displayName ?? "Unavailable project";
    return org.folders[item.slice(2)]?.name ?? item;
  }
  function path(item: string) {
    if (!item) return name(item);
    const segments: string[] = [];
    for (let id = item; id; id = parentOf(org, id)) {
      const label = name(id);
      const project = lookup.get(id);
      const ambiguous = project && members(parentOf(org, id)).some((other) => other !== id && name(other) === label);
      segments.unshift(ambiguous ? `${label} (${project.rootPath})` : label);
    }
    return segments.join(" / ");
  }
  function destinations(items: readonly string[]) {
    const result = [""];
    function visit(parent: string) {
      for (const child of members(parent)) {
        if (!items.every((item) => canMove(org, item, child))) continue;
        result.push(child);
        visit(child);
      }
    }
    visit("");
    return result;
  }
  function canDrop(item: string, target: string, placement: "inside" | "before" | "after", sidebar: boolean) {
    if (placement === "inside") return canMove(org, item, target);
    const parent = parentOf(org, target);
    // An edge beside a promoted child mustn't silently move a row under an invisible parent.
    if (parent.startsWith("p:") && (!lookup.has(parent) || (sidebar && hidden(parent)))) return false;
    return canMove(org, item, parent);
  }
  function search(query: string, adoptersOnly = false) {
    if (!query && !adoptersOnly) return null;
    const term = query.toLowerCase();
    const items = new Set<string>();
    let count = 0;
    function visit(item: string, includeAll: boolean) {
      const p = lookup.get(item);
      const match =
        includeAll || name(item).toLowerCase().includes(term) || !!(p && org.projects[p.ref.id]?.key?.toLowerCase().includes(term));
      const before = items.size;
      for (const child of members(item)) visit(child, match);
      const own = p
        ? (match || p.rootPath.toLowerCase().includes(term)) && (!adoptersOnly || !!awfVersions?.get(p.ref.id))
        : match && !adoptersOnly;
      if (p && own) count++;
      if (own || items.size > before) items.add(item);
    }
    for (const item of members("")) visit(item, false);
    return { items, count };
  }
  return { hostId, org, projects, lookup, name, path, destinations, canDrop, nextSibling, activity, search, members, hidden, awfVersions };
}
export type Library = ReturnType<typeof buildLibrary>;
export function visibleItems(lib: Library, parent: string, sidebar: boolean): string[] {
  const items = lib.members(parent);
  if (!sidebar) return items;
  return items.flatMap((item) => (lib.hidden(item) ? visibleItems(lib, item, true) : [item]));
}

export function workspaceRows(lib: Library, query: string) {
  const matches = lib.search(query)?.items;
  const rows: { item: string; depth: number }[] = [];
  function visit(parent: string, depth: number) {
    for (const item of visibleItems(lib, parent, true)) {
      if (matches && !matches.has(item)) continue;
      const end = rows.push({ item, depth });
      visit(item, depth + 1);
      // Folders are headings only. Omit those with no selectable descendants.
      if (rows.length === end && !lib.lookup.has(item)) rows.pop();
    }
  }
  visit("", 0);
  return rows;
}
