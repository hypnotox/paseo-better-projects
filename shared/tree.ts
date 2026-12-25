import { type Ordering, type Organization, type SortMode, treeNode } from "./model";

export interface TreeProject {
  id: string;
  name: string;
  recent?: number | undefined;
  pinned?: boolean | undefined;
}

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export function parentOf(org: Organization, item: string): string {
  return treeNode(org, item)?.parent ?? "";
}

export function ordering(org: Organization, parent: string): Ordering | undefined {
  return parent ? treeNode(org, parent) : org.root;
}

// Registered projects don't need settings until another node references them.
function ensureParent(org: Organization, parent: string): Organization {
  if (!parent.startsWith("p:") || treeNode(org, parent)) return org;
  return { ...org, projects: { ...org.projects, [parent.slice(2)]: {} } };
}

export function addFolder(org: Organization, parent: string, id: string, name: string): Organization {
  return { ...ensureParent(org, parent), folders: { ...org.folders, [id]: { name, parent } } };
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
    if ((options?.parent ?? "") === parent) {
      rows.set(`p:${project.id}`, { name: project.name, recent: project.recent ?? 0, pinned: !!(project.pinned || options?.favorite) });
    }
  }
  // Keep the position of a missing parent while its registered descendants
  // are shown in its place. Only real projects can be moved or accept drops.
  for (const node of [...Object.values(org.projects), ...Object.values(org.folders)]) {
    const id = node.parent;
    if (id?.startsWith("p:") && !rows.has(id) && parentOf(org, id) === parent) {
      rows.set(id, { name: "Unavailable project", recent: 0, pinned: false });
    }
  }
  // All siblings must be known before rolling up descendants, including projects
  // registered before their parents.
  if (sort === "recent" || sort === "pinned") {
    for (const project of projects) {
      const options = org.projects[project.id];
      let ancestor = options?.parent;
      while (ancestor && ancestor !== parent && !rows.has(ancestor)) ancestor = parentOf(org, ancestor);
      const group = ancestor && rows.get(ancestor);
      if (group) {
        group.recent = Math.max(group.recent, project.recent ?? 0);
        group.pinned ||= !!(project.pinned || options?.favorite);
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
  const id = parent.slice(2);
  if (parent.startsWith("p:")) return { ...org, projects: { ...org.projects, [id]: { ...org.projects[id], ...change } } };
  const folder = org.folders[id];
  if (!folder) return org;
  return { ...org, folders: { ...org.folders, [id]: { ...folder, ...change } } };
}

export function setSort(org: Organization, projects: readonly TreeProject[], parent: string, sort: SortMode): Organization {
  if (parent.startsWith("p:") && !projects.some((p) => `p:${p.id}` === parent)) return org;
  const tree = ensureParent(org, parent);
  const current = ordering(tree, parent);
  if (!current || (current.sort ?? "name") === sort) return org;
  if (sort === "manual" && !current.order) return withOrdering(tree, parent, { sort, order: children(tree, projects, parent) });
  return withOrdering(tree, parent, { sort });
}

export function canMove(org: Organization, item: string, parent: string): boolean {
  const valid = (id: string) => (id.startsWith("p:") ? id.length > 2 : !!treeNode(org, id));
  if (!valid(item) || (parent && !valid(parent))) return false;
  for (let id = parent; id; id = parentOf(org, id)) {
    if (id === item) return false;
  }
  return true;
}

function withoutPositions(org: Organization, parent: string, items: Set<string>): Organization {
  const order = ordering(org, parent)?.order;
  return order ? withOrdering(org, parent, { order: order.filter((id) => !items.has(id)) }) : org;
}

/** Omit before to move inside a parent. An explicit sibling (or "" for the end) requests a manual position. */
export function move(
  org: Organization,
  projects: readonly TreeProject[],
  item: string | readonly string[],
  parent: string,
  before?: string,
): Organization {
  const items = new Set<string>();
  const knownProjects = new Set<string>(projects.map((project) => `p:${project.id}`));
  if (parent.startsWith("p:") && !knownProjects.has(parent)) return org;
  const sources = new Set<string>();
  const selected = new Set(typeof item === "string" ? [item] : item);
  for (const id of selected) {
    if (!canMove(org, id, parent) || (id.startsWith("p:") && !knownProjects.has(id))) return org;
    const from = parentOf(org, id);
    // A selected descendant already travels with its selected ancestor.
    let ancestor = from;
    while (ancestor && !selected.has(ancestor)) ancestor = parentOf(org, ancestor);
    if (ancestor) continue;
    if (from === parent && before === undefined) continue;
    items.add(id);
    if (from !== parent) sources.add(from);
  }
  if (!items.size) return org;

  let next = ensureParent(org, parent);
  const destination = ordering(next, parent);
  if (!destination) return org;
  if (before !== undefined || destination.sort === "manual") {
    const current = children(next, projects, parent);
    const order = current.filter((id) => !items.has(id));
    const index = before ? order.indexOf(before) : order.length;
    if (index < 0) return org;
    order.splice(index, 0, ...items);
    if (!sources.size && order.every((id, i) => id === current[i])) return org;
    next = withOrdering(next, parent, { sort: "manual", order });
  }

  if (!sources.size) return next;
  for (const from of sources) next = withoutPositions(next, from, items);
  const folders = { ...next.folders };
  const options = { ...next.projects };
  for (const id of items) {
    const key = id.slice(2);
    const folder = id.startsWith("f:") && folders[key];
    if (folder) folders[key] = { ...folder, parent };
    else options[key] = { ...options[key], parent };
  }
  return { ...next, folders, projects: options };
}

/** Only stale, unregistered projects can be pruned with an otherwise empty parent. */
function removeEmpty(org: Organization, item: string, registered?: ReadonlySet<string>): Organization {
  const projects = { ...org.projects };
  function empty(parent: string): boolean {
    if (Object.values(org.folders).some((folder) => folder.parent === parent)) return false;
    for (const [id, options] of Object.entries(projects)) {
      if (options.parent !== parent) continue;
      if (!registered || registered.has(id) || !empty(`p:${id}`)) return false;
      delete projects[id];
    }
    return true;
  }
  if (!empty(item)) return org;
  const folders = { ...org.folders };
  if (item.startsWith("p:")) delete projects[item.slice(2)];
  else delete folders[item.slice(2)];
  return withoutPositions({ ...org, folders, projects }, parentOf(org, item), new Set([item]));
}

export function removeFolder(org: Organization, item: string, registered?: ReadonlySet<string>): Organization {
  return item.startsWith("f:") && treeNode(org, item) ? removeEmpty(org, item, registered) : org;
}

export function removeProject(org: Organization, item: string, registered?: ReadonlySet<string>): Organization {
  return item.startsWith("p:") ? removeEmpty(org, item, registered) : org;
}
