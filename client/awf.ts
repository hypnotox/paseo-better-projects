import { isAwfProjectVersions, type LoadAwf } from "paseo-plugin-core/contracts/awf";

type Request = { serverId: string; load: LoadAwf; roots: string };
export type HostVersions = Request & { versions: ReadonlyMap<string, string | null> | null };

// An absent provider has no state. A registered provider is pending until it
// returns a map, or null on failure. Only the current request can supply badges.
export function awfForHost(
  providers: ReadonlyMap<string, LoadAwf> | undefined,
  serverId: string,
  projects: readonly { hostId: string; ref: { id: string }; rootPath: string }[],
  results: readonly HostVersions[],
) {
  const load = providers?.get(serverId);
  if (!load) return;
  const roots = JSON.stringify(projects.filter((p) => p.hostId === serverId).map((p) => [p.ref.id, p.rootPath]));
  const result = results.find((entry) => entry.serverId === serverId && entry.load === load && entry.roots === roots);
  return { serverId, load, roots, versions: result?.versions };
}

export async function loadVersions({ serverId, load, roots }: Request): Promise<HostVersions> {
  const request = { serverId, load, roots };
  try {
    const rows = await load({ serverId });
    if (isAwfProjectVersions(rows)) return { ...request, versions: new Map(rows.map(({ projectId, version }) => [projectId, version])) };
  } catch {
    // Surface provider failures alongside unreadable markers for this host.
  }
  return { ...request, versions: null };
}

export function awfFilter(
  libraries: readonly {
    host: { label: string };
    lib: { projects: readonly { id: string }[] };
    provider: { versions: HostVersions["versions"] | undefined } | undefined;
  }[],
  requested: boolean,
) {
  let hasAwf = false;
  let loadingAwf = false;
  const incompleteAwf: string[] = [];
  for (const { host, lib, provider } of libraries) {
    if (!provider) continue;
    hasAwf = true;
    if (!requested || !lib.projects.length) continue;
    const { versions } = provider;
    if (versions === undefined) loadingAwf = true;
    else if (versions === null || lib.projects.some((p) => versions.get(p.id) === null)) incompleteAwf.push(host.label);
  }
  return { hasAwf, adoptersOnly: requested && hasAwf, loadingAwf, incompleteAwf };
}
