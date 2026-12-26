import type { PluginWorkspaceSnapshot, WorkspaceIndicator } from "@getpaseo/plugin";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import { sidebarActivity } from "./attention";
import type { DataState } from "./data";
import { disclosure } from "./disclosure";
import { Hit, Label, row, Tool, useUI } from "./ui";

export function Sessions({ data, sidebar }: { data: DataState; sidebar: PluginSidebarViewProps }) {
  const { colors: c, compact, dense } = useUI();
  const { sessions, pending } = sidebarActivity(data.workspaces, data.agents);
  const { expanded, toggle } = disclosure(data.device, true, "", "sessions", true);
  const hosts = new Map(data.libraries.map(({ host }) => [host.serverId, host]));
  const indicators: Record<WorkspaceIndicator, [string, string]> = {
    done: ["PanelsTopLeft", c.foregroundMuted],
    running: ["Activity", c.statusSuccess],
    waiting: ["Clock", c.foregroundMuted],
    needs_input: ["MessageCircleQuestion", c.statusWarning],
    failed: ["CircleX", c.statusDanger],
    attention: ["CircleCheck", c.statusSuccess],
  };

  function caption(title: string, hostId: string, workspace?: PluginWorkspaceSnapshot) {
    const host = hosts.get(hostId);
    const context = [workspace?.projectDisplayName, hosts.size > 1 && host?.label, host?.status !== "online" && host?.status]
      .filter(Boolean)
      .join(" · ");
    return (
      <View style={{ flex: 1, gap: dense ? 0 : 2 }}>
        <Label lines={1} size={14}>
          {title}
        </Label>
        {!!context && (
          <Label muted size={12} lines={1}>
            {context}
          </Label>
        )}
      </View>
    );
  }

  function sessionRow({ workspace: ws, agents, pending: requests }: (typeof sessions)[number]) {
    const online = hosts.get(ws.hostId)?.status === "online";
    const team = disclosure(data.device, true, ws.hostId, `w:${ws.id}`, false);
    const [icon, color] = indicators[requests.length ? "needs_input" : ws.indicator];
    return (
      <View key={ws.ref.key}>
        <View style={{ ...row, gap: 0 }}>
          <Hit
            label={`Open ${ws.name}`}
            onPress={() => sidebar.navigation.openWorkspace(ws.ref)}
            disabled={!online}
            selected={sidebar.active.workspace?.key === ws.ref.key}
            style={{ flex: 1, paddingHorizontal: 6, paddingVertical: dense ? 3 : 6, minHeight: compact ? 44 : dense ? 32 : 38 }}
          >
            <Icon
              name={ws.kind === "worktree" && ws.indicator === "done" && !requests.length ? "GitBranch" : icon}
              size={15}
              color={color}
            />
            {caption(ws.name, ws.hostId, ws)}
            {!!ws.pinnedAt && <Icon name="Pin" size={14} color={c.foregroundMuted} />}
          </Hit>
          {agents.length > 0 && (
            <Tool icon={team.expanded ? "ChevronDown" : "ChevronRight"} label={`Agents in ${ws.name}`} onPress={team.toggle} />
          )}
        </View>
        {team.expanded &&
          agents.map((agent) => (
            <Hit
              key={agent.ref.key}
              label={`Open ${agent.title || agent.provider}`}
              onPress={() => sidebar.navigation.openAgent(agent.ref)}
              disabled={!online}
              selected={sidebar.active.agent?.key === agent.ref.key}
              style={{ marginLeft: 22, paddingHorizontal: 6, minHeight: compact ? 40 : 30 }}
            >
              <Icon
                name={agent.status === "running" ? "Activity" : "Bot"}
                size={14}
                color={agent.status === "running" ? c.statusSuccess : c.foregroundMuted}
              />
              <Label size={13} lines={1}>
                {agent.title || agent.provider}
              </Label>
            </Hit>
          ))}
      </View>
    );
  }

  return (
    <View style={{ maxHeight: "50%", flexShrink: 1, paddingHorizontal: 10, borderBottomWidth: 1, borderColor: c.border }}>
      <Hit
        label={expanded ? "Collapse active sessions" : "Expand active sessions"}
        onPress={toggle}
        style={{ minHeight: compact ? 42 : 34 }}
      >
        <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={14} color={c.foregroundMuted} />
        <Label flex weight="600">
          Active sessions
        </Label>
        <Label muted size={12}>
          {sessions.length}
        </Label>
      </Hit>
      {(expanded || pending.length > 0) && (
        <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>
          {pending.length > 0 && (
            <View style={{ gap: 2, padding: 8, backgroundColor: c.surface1, borderRadius: 10 }}>
              <View style={row}>
                <Icon name="MessageCircleQuestion" size={15} color={c.statusWarning} />
                <Label size={13} weight="600">
                  Needs input · {pending.length}
                </Label>
              </View>
              {pending.map((request) => {
                const title = request.agent ? request.agent.title || request.agent.provider : request.workspace.name;
                return (
                  <Hit
                    label={`Open ${title}`}
                    key={request.agent ? `a:${request.agent.ref.key}` : `w:${request.workspace.ref.key}`}
                    onPress={() =>
                      request.agent
                        ? sidebar.navigation.openAgent(request.agent.ref)
                        : sidebar.navigation.openWorkspace(request.workspace.ref)
                    }
                    disabled={hosts.get(request.hostId)?.status !== "online"}
                    style={{ padding: 6 }}
                  >
                    {caption(title, request.hostId, request.workspace)}
                    <Icon name="ArrowUpRight" color={c.foregroundMuted} size={15} />
                  </Hit>
                );
              })}
            </View>
          )}
          {expanded && sessions.map(sessionRow)}
          {expanded && !sessions.length && (
            <Label muted size={13}>
              No active sessions
            </Label>
          )}
        </ScrollView>
      )}
    </View>
  );
}
