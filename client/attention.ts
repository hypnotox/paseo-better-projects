import type { PluginAgentSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";

export type Workspace = Pick<PluginWorkspaceSnapshot, "hostId" | "id" | "indicator" | "background">;
export type Agent = Pick<PluginAgentSnapshot, "hostId" | "id" | "workspaceId" | "attentionReason" | "requiresAttention" | "background">;
type Request<W, A> = { hostId: string; workspace: W; agent: A };
type Pending<W, A> = Request<W | undefined, A> | Request<W, null>;

export function needsInput(a: Agent): boolean {
  return !a.background && a.requiresAttention && a.attentionReason === "permission";
}

function key(hostId: string, id: string): string {
  return JSON.stringify([hostId, id]);
}

export function groupActivity<W extends Workspace, A extends Agent>(workspaces: readonly W[], agents: readonly A[]) {
  const teams = new Map<string, { workspace: W; agents: A[]; pending: Request<W, A | null>[] }>();
  const pending: Pending<W, A>[] = [];
  for (const workspace of workspaces) {
    teams.set(key(workspace.hostId, workspace.id), { workspace, agents: [], pending: [] });
  }
  const seen = new Set<string>();
  for (const agent of agents) {
    if (agent.background) continue;
    const id = key(agent.hostId, agent.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const team = teams.get(key(agent.hostId, agent.workspaceId));
    if (team?.workspace.background) continue;
    team?.agents.push(agent);
    if (!needsInput(agent)) continue;
    // Agent and workspace subscriptions can publish in either order.
    if (team) {
      const request = { hostId: agent.hostId, workspace: team.workspace, agent };
      team.pending.push(request);
      pending.push(request);
    } else {
      pending.push({ hostId: agent.hostId, workspace: undefined, agent });
    }
  }
  const visible = [...teams.values()].filter(({ workspace }) => !workspace.background);
  for (const team of visible) {
    const { workspace } = team;
    if (team.pending.length || workspace.indicator !== "needs_input") continue;
    const request = { hostId: workspace.hostId, workspace, agent: null };
    team.pending.push(request);
    pending.push(request);
  }
  return { teams: visible, pending };
}

export function pendingRequests<W extends Workspace, A extends Agent>(workspaces: readonly W[], agents: readonly A[]): Pending<W, A>[] {
  return groupActivity(workspaces, agents).pending;
}

// Collection hooks expose refs, grouped by the SDK's host-qualified workspace key.
type Ref = { key: string };
export function headerCount(
  requests: readonly (Ref & { items: readonly unknown[] })[],
  waiting: readonly Ref[],
  background: readonly Ref[],
): number {
  const hidden = new Set(background.map((ws) => ws.key));
  const counts = new Map(waiting.map((ws) => [ws.key, 1]));
  for (const group of requests) {
    if (!hidden.has(group.key)) counts.set(group.key, group.items.length);
  }
  return [...counts.values()].reduce((total, count) => total + count, 0);
}
