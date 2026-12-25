import type { PluginAgentSnapshot, PluginWorkspaceSnapshot, RpcOutput } from "@getpaseo/plugin";
import { type PluginScreenProps, usePaseo, useRpc, useTerminals } from "@getpaseo/plugin/client";
import { Icon, ProjectIcon } from "@getpaseo/plugin/client/ui";
import { Component, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { workspaceName } from "../shared/model";
import { gitStatusRpc } from "../shared/rpc";
import type { Actions } from "./actions";
import { type Agent, groupActivity, needsInput, type Workspace } from "./attention";
import type { DataState } from "./data";
import type { Library } from "./library";
import { Button, Hit, Label, Notice, row, Tool, useUI, wrap } from "./ui";

type Props = {
  data: DataState;
  lib: Library;
  item: string;
  actions: Actions;
  navigation: PluginScreenProps["navigation"];
};

function time(value: string | null): number {
  return value ? Date.parse(value) || 0 : 0;
}

function when(value: number): string {
  if (!value) return "No recent activity";
  return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function projectActivity<
  W extends Workspace & Pick<PluginWorkspaceSnapshot, "projectId" | "lastPromptAt" | "createdAt">,
  A extends Agent & Pick<PluginAgentSnapshot, "lastActivityAt">,
>(hostId: string, projectId: string, workspaces: readonly W[], agents: readonly A[]) {
  const { teams } = groupActivity(
    workspaces.filter((ws) => ws.hostId === hostId && ws.projectId === projectId),
    agents.filter((a) => a.hostId === hostId),
  );
  return teams
    .map(({ workspace, agents: team, pending }) => {
      team.sort((a, b) => time(b.lastActivityAt) - time(a.lastActivityAt));
      pending.sort((a, b) => time(b.agent?.lastActivityAt ?? null) - time(a.agent?.lastActivityAt ?? null));
      const recent = Math.max(time(workspace.lastPromptAt ?? workspace.createdAt), time(team[0]?.lastActivityAt ?? null));
      return { workspace, agents: team, recent, pending };
    })
    .sort((a, b) => b.recent - a.recent);
}

export function Detail({ data, lib, item, actions, navigation }: Props) {
  const { colors: c, showKeys, compact } = useUI();
  const paseo = usePaseo();
  const host = data.libraries.find((x) => x.host.serverId === lib.hostId)?.host;
  const online = host?.status === "online";
  const canNavigate = online && !!navigation;
  const local = lib.hostId === data.local;
  const terminal = useNewTerminal();
  const project = lib.lookup.get(item);
  if (!project) return <Notice text="This project is no longer available." />;
  const options = lib.org.projects[project.ref.id];
  const git = project.kind === "git";
  const activity = projectActivity(lib.hostId, project.ref.id, data.workspaces, data.agents);
  const worktrees = activity.filter(({ workspace }) => workspace.kind === "worktree").length;
  const agentCount = activity.reduce((n, group) => n + group.agents.length, 0);
  const name = (ws: PluginWorkspaceSnapshot) => workspaceName(ws.name, options);
  const openWorkspace = (ws: PluginWorkspaceSnapshot) => navigation?.openWorkspace({ workspaceId: ws.id, serverId: ws.hostId });
  const openAgent = (agent: PluginAgentSnapshot) => navigation?.openAgent({ agentId: agent.id, serverId: agent.hostId });
  const pending = activity
    .flatMap((group) => group.pending)
    .map(({ workspace, agent }) => ({
      key: (agent ?? workspace).ref.key,
      title: agent ? `${agent.title || agent.provider} · ${name(workspace)}` : name(workspace),
      open: () => (agent ? openAgent(agent) : openWorkspace(workspace)),
    }));
  return (
    <View style={{ gap: 24 }}>
      <View style={{ gap: 14 }}>
        <View style={{ ...row, gap: 12 }}>
          {options?.icon || options?.color ? (
            <View
              style={{
                width: 48,
                height: 48,
                borderRadius: 14,
                backgroundColor: c.surface2,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name={options.icon ?? "Layers"} size={25} color={options.color ?? c.foreground} />
            </View>
          ) : (
            <ProjectIcon project={project.ref} size={48} displayName={project.displayName} />
          )}
          <View style={{ flex: 1, gap: 4 }}>
            <View style={wrap}>
              <Label size={22} weight="600">
                {project.displayName}
              </Label>
              {showKeys && options?.key && (
                <Label muted weight="600" size={13}>
                  {options.key}
                </Label>
              )}
              {options?.favorite && <Icon name="Star" size={15} color={c.statusWarning} />}
              {options?.hidden && <Icon name="EyeOff" size={15} color={c.foregroundMuted} />}
            </View>
            <Text selectable style={{ color: c.foregroundMuted, fontSize: 13 }}>
              {project.rootPath}
            </Text>
          </View>
          {local && (
            <Tool
              icon="Ellipsis"
              label="More project actions"
              disabled={!actions.enabled || !online}
              onPress={() => actions.open({ kind: "menu", item })}
            />
          )}
        </View>
        <View style={{ ...wrap, columnGap: 16 }}>
          <View style={row}>
            <Icon name="Server" size={14} color={c.foregroundMuted} />
            <Label muted size={13}>
              {host?.label ?? lib.hostId}
            </Label>
          </View>
          <View style={row}>
            <Icon name="Clock" size={14} color={c.foregroundMuted} />
            <Label muted size={13}>
              {when(activity[0]?.recent ?? 0)}
            </Label>
          </View>
        </View>
        <View style={wrap}>
          <Button
            icon="Plus"
            variant="primary"
            label={git ? "New agent or worktree" : "New agent"}
            disabled={!online}
            onPress={() => paseo.projects.ref(project.ref).open()}
          />
          {local && (
            <Button
              icon="Pencil"
              label="Edit"
              disabled={!actions.enabled || !online}
              onPress={() => actions.open({ kind: "edit", item })}
            />
          )}
        </View>
        {!online && <Notice text="Host offline. Showing the last available activity." />}
        {terminal.focus}
        {terminal.issue && <Notice text={terminal.issue} danger />}
      </View>

      {!!pending.length && (
        <View style={{ gap: 4, padding: 12, borderWidth: 1, borderRadius: 12, borderColor: c.statusWarning }}>
          <View style={row}>
            <Icon name="CircleAlert" size={17} color={c.statusWarning} />
            <Label weight="600">{`Needs input · ${pending.length}`}</Label>
          </View>
          {pending.map((request) => (
            <Hit key={request.key} label={request.title} disabled={!canNavigate} onPress={request.open} style={{ minHeight: 40 }}>
              <Label flex lines={2}>
                {request.title}
              </Label>
              <Icon name="ArrowUpRight" color={c.foregroundMuted} size={16} />
            </Hit>
          ))}
        </View>
      )}

      {git && local && online && data.identity === lib.hostId && (
        <GitPanel key={project.ref.key} serverId={lib.hostId} projectId={project.ref.id} />
      )}

      <View style={{ gap: 12 }}>
        <View style={{ ...wrap, justifyContent: "space-between" }}>
          <Label weight="600" size={16}>{`Workspaces · ${activity.length}`}</Label>
          <Label muted size={13}>
            {[git ? `${worktrees} worktree${worktrees === 1 ? "" : "s"}` : "", `${agentCount} agent${agentCount === 1 ? "" : "s"}`]
              .filter(Boolean)
              .join(" · ")}
          </Label>
        </View>
        {!activity.length && <Notice text="No active workspaces yet. Start an agent to create one." />}
        {activity.map(({ workspace: ws, agents, recent }) => (
          <View
            key={ws.ref.key}
            style={{ borderRadius: 12, borderWidth: 1, borderColor: c.border, paddingHorizontal: 12, paddingVertical: 6 }}
          >
            <View style={row}>
              <Hit label={name(ws)} onPress={() => openWorkspace(ws)} disabled={!canNavigate} style={{ flex: 1, paddingVertical: 8 }}>
                <Icon name={ws.kind === "worktree" ? "GitFork" : "Folder"} color={c.foregroundMuted} size={18} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Label weight="600">{name(ws)}</Label>
                  <View style={wrap}>
                    <Label size={12} muted>
                      {[ws.kind === "worktree" ? "Worktree" : "", ws.branch, when(recent)].filter(Boolean).join(" · ")}
                    </Label>
                    {ws.diffStat && (ws.diffStat.additions > 0 || ws.diffStat.deletions > 0) && (
                      <View style={{ ...row, gap: 4 }}>
                        <Label size={12} weight="500" color={c.statusSuccess}>{`+${ws.diffStat.additions}`}</Label>
                        <Label size={12} weight="500" color={c.statusDanger}>{`−${ws.diffStat.deletions}`}</Label>
                      </View>
                    )}
                  </View>
                  {ws.kind === "worktree" && (
                    <Label size={12} muted>
                      {ws.directory}
                    </Label>
                  )}
                </View>
              </Hit>
              <Hit
                label={`New terminal in ${name(ws)}`}
                disabled={!online || terminal.busy || !!ws.archivingAt}
                style={{ minHeight: 40, paddingHorizontal: 9 }}
                onPress={() => terminal.start(ws)}
              >
                <Icon name="Terminal" size={17} color={c.foregroundMuted} />
                {!compact && (
                  <Label size={13} weight="500">
                    {"Terminal"}
                  </Label>
                )}
              </Hit>
            </View>
            {agents.map((agent) => (
              <Hit
                key={agent.ref.key}
                label={agent.title || agent.provider}
                onPress={() => openAgent(agent)}
                disabled={!canNavigate}
                style={{ minHeight: 52, borderTopWidth: 1, borderTopColor: c.border, paddingVertical: 6 }}
              >
                <Icon name="Bot" size={16} color={c.foregroundMuted} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Label lines={2}>{agent.title || agent.provider}</Label>
                  <Label muted size={12}>{`${agent.provider} · ${when(time(agent.lastActivityAt))}`}</Label>
                </View>
                <Label
                  size={12}
                  weight="500"
                  color={
                    needsInput(agent)
                      ? c.statusWarning
                      : agent.status === "error"
                        ? c.statusDanger
                        : agent.status === "running"
                          ? c.statusSuccess
                          : c.foregroundMuted
                  }
                >
                  {needsInput(agent) ? "Needs input" : agent.status}
                </Label>
              </Hit>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

type TerminalTarget = { id: string; hostId: string };
type Finish = (issue?: string) => void;

function useNewTerminal() {
  const paseo = usePaseo();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<TerminalTarget | null>(null);
  const [issue, setIssue] = useState("");
  const finish = useCallback((message = "") => {
    setTarget(null);
    setBusy(false);
    pending.current = false;
    setIssue(message);
  }, []);
  async function create(ws: PluginWorkspaceSnapshot) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setIssue("");
    try {
      const terminal = await paseo.workspaces.ref(ws.ref).terminals.create();
      setTarget({ id: terminal.id, hostId: ws.hostId });
    } catch (error) {
      finish(String(error));
    }
  }
  const focus = target && (
    <TerminalBoundary finish={finish}>
      <TerminalFocus target={target} finish={finish} />
    </TerminalBoundary>
  );
  return { start: (ws: PluginWorkspaceSnapshot) => void create(ws), busy, issue, focus };
}

// Paseo throws terminal subscription failures during render. Keep the rest of the project usable.
class TerminalBoundary extends Component<{ finish: Finish; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error) {
    this.props.finish(`Terminal created. Could not open it. ${error.message}`);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function TerminalFocus({ target, finish }: { target: TerminalTarget; finish: Finish }) {
  const paseo = usePaseo();
  const refs = useTerminals({ hosts: [target.hostId] });
  const ref = refs.find((entry) => entry.id === target.id && entry.hostId === target.hostId);
  useEffect(() => {
    if (ref) {
      paseo.terminals.ref(ref).focus();
      finish();
      return;
    }
    const timeout = setTimeout(() => finish("Terminal created. Open the workspace to find it."), 5000);
    return () => clearTimeout(timeout);
  }, [paseo, ref, finish]);
  return null;
}

function GitPanel({ serverId, projectId }: { serverId: string; projectId: string }) {
  const { colors: c } = useUI();
  const load = useRpc(gitStatusRpc);
  const [result, setResult] = useState<RpcOutput<typeof gitStatusRpc> | Error | null>(null);
  const [expanded, setExpanded] = useState<"branches" | "files" | null>(null);
  useEffect(() => {
    if (result) return;
    let active = true;
    void load({ serverId, projectId }).then(
      (data) => {
        if (active) setResult(data);
      },
      (error) => {
        if (active) setResult(error instanceof Error ? error : Error(String(error)));
      },
    );
    return () => {
      active = false;
    };
  }, [load, serverId, projectId, result]);
  const git = result instanceof Error ? null : result;
  const [head, ...changes] = git?.status.split("\n") ?? [];
  return (
    <View style={{ backgroundColor: c.surface1, borderRadius: 12, padding: 14, gap: 10 }}>
      <View style={row}>
        <Icon name="GitBranch" color={c.foregroundMuted} size={17} />
        <Label flex weight="600">
          {head?.replace(/^## /, "") || "Git status"}
        </Label>
        <Tool label="Refresh Git status" icon="RefreshCw" disabled={!result} onPress={() => setResult(null)} />
      </View>
      {result instanceof Error && <Notice danger text={result.message} />}
      {!result && <Label muted>{"Reading Git status…"}</Label>}
      {git && (
        <>
          <View style={{ ...wrap, justifyContent: "space-between" }}>
            {changes.length ? (
              <Button
                variant="quiet"
                label={`${changes.length} change${changes.length === 1 ? "" : "s"}`}
                icon={expanded === "files" ? "ChevronUp" : "ChevronDown"}
                onPress={() => setExpanded(expanded === "files" ? null : "files")}
              />
            ) : (
              <Label size={13} color={c.statusSuccess}>
                {"No changes outside submodules"}
              </Label>
            )}
            <Button
              label={`${git.branches.length} local branch${git.branches.length === 1 ? "" : "es"}`}
              icon={expanded === "branches" ? "ChevronUp" : "ChevronDown"}
              disabled={!git.branches.length}
              variant="quiet"
              onPress={() => setExpanded(expanded === "branches" ? null : "branches")}
            />
          </View>
          {expanded && (
            <Text selectable style={{ fontSize: 13, lineHeight: 20, color: c.foreground }}>
              {(expanded === "branches" ? git.branches : changes).join("\n")}
            </Text>
          )}
        </>
      )}
    </View>
  );
}
