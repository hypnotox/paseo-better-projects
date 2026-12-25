import {
  normalizeWorkspaceText,
  stripWorkspacePrefix,
  WORKSPACE_PREFIX_KEY,
  WORKSPACE_PREFIX_SEPARATOR,
  type WorkspaceLike,
  type WorkspacePrefixPlan,
  workspacePrefixOf,
} from "paseo-plugin-core/contracts/better-projects";

/** Ensure `<prefix> - ` appears once at the start of a normalized title. */
export function prefixWorkspaceTitle(title: string, prefix: string): string {
  const normalized = normalizeWorkspaceText(title);
  if (normalized === null) return "";
  const key = normalizeWorkspaceText(prefix);
  if (key === null) return normalized;
  const lead = `${key}${WORKSPACE_PREFIX_SEPARATOR}`;
  if (normalized.startsWith(lead) || normalized === `${key} -`) return normalized;
  return `${lead}${normalized}`;
}

/** Plan the minimal title and metadata writes needed to reconcile a workspace with a desired project key. */
export function planWorkspacePrefixSync(workspace: WorkspaceLike, desiredKey: string | null | undefined): WorkspacePrefixPlan {
  const targetKey = normalizeWorkspaceText(desiredKey);
  const rawTitle = normalizeWorkspaceText(workspace.title);
  const storedPrefix = workspacePrefixOf(workspace);
  const meta = workspace.metadata;
  const hasStoredEntry =
    meta !== undefined && meta !== null && Object.hasOwn(meta, WORKSPACE_PREFIX_KEY) && meta[WORKSPACE_PREFIX_KEY] !== null;
  const metaMatches = targetKey === null ? !hasStoredEntry : meta?.[WORKSPACE_PREFIX_KEY] === targetKey;

  let nextTitle: string | undefined;
  if (rawTitle !== null) {
    let baseTopic = rawTitle;
    if (storedPrefix !== null && storedPrefix !== targetKey) {
      const stripped = stripWorkspacePrefix(rawTitle, storedPrefix);
      if (stripped.stripped && stripped.topic !== null) baseTopic = stripped.topic;
    }
    const desiredTitle = targetKey !== null ? prefixWorkspaceTitle(baseTopic, targetKey) : baseTopic;
    if (desiredTitle !== rawTitle) nextTitle = desiredTitle;
  }

  const plan: { nextTitle?: string; nextMetadata?: string | null } = {};
  if (nextTitle !== undefined) plan.nextTitle = nextTitle;
  if (!metaMatches) plan.nextMetadata = targetKey;
  return plan;
}
