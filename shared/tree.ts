import type { Folder, Ordering, Organization, SortMode } from "./model";

export interface TreeProject {
  id: string;
  name: string;
  recent?: number | undefined;
  pinned?: boolean | undefined;
}

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function folderFor(org: Organization, item: string): Folder | undefined {
  const key = item.slice(2);
  return item.startsWith("f:") && Object.hasOwn(org.folders, key) ? org.folders[key] : undefined;
}

export function parentOf(org: Organization, item: string): string {
  const entry = item.startsWith("p:") ? org.projects[item.slice(2)] : folderFor(org, item);
  return entry?.parent ?? "";
}

function ordering(org: Organization, parent: string): Ordering | undefined {
  return parent ? folderFor(org, parent) : org.root;
}

/** Pass the full host list. Filtering comes after ordering so hidden rows keep their positions. */
export function children(org: Organization, projects: readonly TreeProject[], parent = ""): string[] {
  const settings = ordering(org, parent);
  if (!settings) return [];
  const rows = new Map<string, { name: string; recent: number; pinned: boolean }>();
  for (const [id, folder] of Object.entries(org.folders)) {
    if ((folder.parent ?? "") === parent) rows.set(`f:${id}`, { name: folder.name, recent: 0, pinned: false });
  }
  const { sort = "name", order = [] } = settings;
  for (const project of projects) {
    const options = org.projects[project.id];
    let folder = options?.parent ?? "";
    const recent = project.recent ?? 0;
    const pinned = !!(project.pinned || options?.favorite);
    if (folder === parent) {
      rows.set(`p:${project.id}`, { name: project.name, recent, pinned });
    } else if (sort === "recent" || sort === "pinned") {
      // Roll up activity and pins through collapsed descendants as well.
      while (folder && !rows.has(folder)) folder = parentOf(org, folder);
      const group = rows.get(folder);
      if (group) {
        group.recent = Math.max(group.recent, recent);
        group.pinned ||= pinned;
      }
    }
  }
  if (sort === "manual") {
    const known = order.filter((item) => rows.delete(item));
    return [...known, ...rows.keys()];
  }
  return [...rows]
    .sort(([, a], [, b]) => {
      if (sort === "recent" && a.recent !== b.recent) return b.recent - a.recent;
      if (sort === "pinned" && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return byName.compare(a.name, b.name);
    })
    .map(([item]) => item);
}

function withOrdering(org: Organization, parent: string, change: Ordering): Organization {
  if (!parent) return { ...org, root: { ...org.root, ...change } };
  const folder = folderFor(org, parent);
  if (!folder) return org;
  return { ...org, folders: { ...org.folders, [parent.slice(2)]: { ...folder, ...change } } };
}

export function setSort(org: Organization, projects: readonly TreeProject[], parent: string, sort: SortMode): Organization {
  const current = ordering(org, parent);
  if (!current || (current.sort ?? "name") === sort) return org;
  if (sort === "manual" && !current.order) return withOrdering(org, parent, { sort, order: children(org, projects, parent) });
  return withOrdering(org, parent, { sort });
}

export function canMove(org: Organization, item: string, parent: string): boolean {
  if (!item.startsWith("p:") && !folderFor(org, item)) return false;
  if (parent && !folderFor(org, parent)) return false;
  for (let id = parent; id; id = parentOf(org, id)) {
    if (id === item) return false;
  }
  return true;
}

function withoutPositions(org: Organization, parent: string, items: Set<string>): Organization {
  const order = ordering(org, parent)?.order;
  return order ? withOrdering(org, parent, { order: order.filter((id) => !items.has(id)) }) : org;
}

/** Omit before for a folder drop. An explicit sibling (or "" for the end) requests a manual position. */
export function move(
  org: Organization,
  projects: readonly TreeProject[],
  item: string | readonly string[],
  parent: string,
  before?: string,
): Organization {
  const items = new Set<string>();
  const knownProjects = new Set<string>(projects.map((project) => `p:${project.id}`));
  const sources = new Set<string>();
  for (const id of typeof item === "string" ? [item] : item) {
    if (!canMove(org, id, parent) || (id.startsWith("p:") && !knownProjects.has(id))) return org;
    const from = parentOf(org, id);
    if (from === parent && before === undefined) continue;
    items.add(id);
    if (from !== parent) sources.add(from);
  }
  if (!items.size) return org;

  const destination = ordering(org, parent);
  if (!destination) return org;
  let next = org;
  if (before !== undefined || destination.sort === "manual") {
    const current = children(org, projects, parent);
    const order = current.filter((id) => !items.has(id));
    const index = before ? order.indexOf(before) : order.length;
    if (index < 0) return org;
    order.splice(index, 0, ...items);
    if (!sources.size && order.every((id, i) => id === current[i])) return org;
    next = withOrdering(org, parent, { sort: "manual", order });
  }

  if (!sources.size) return next;
  for (const from of sources) next = withoutPositions(next, from, items);
  const folders = { ...next.folders };
  const options = { ...next.projects };
  for (const id of items) {
    const key = id.slice(2);
    const folder = folderFor(next, id);
    if (folder) folders[key] = { ...folder, parent };
    else options[key] = { ...options[key], parent };
  }
  return { ...next, folders, projects: options };
}

export function removeFolder(org: Organization, item: string, registered?: ReadonlySet<string>): Organization {
  if (!folderFor(org, item) || Object.values(org.folders).some((folder) => folder.parent === item)) return org;
  const projects = { ...org.projects };
  for (const [id, options] of Object.entries(projects)) {
    if (options.parent !== item) continue;
    // A project removed outside Better Projects can leave its metadata behind.
    if (!registered || registered.has(id)) return org;
    delete projects[id];
  }
  const next = withoutPositions(org, parentOf(org, item), new Set([item]));
  const folders = { ...next.folders };
  delete folders[item.slice(2)];
  return { ...next, folders, projects };
}
