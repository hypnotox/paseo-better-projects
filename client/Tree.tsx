import type { PluginAgentSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, ProjectIcon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import type { Actions } from "./actions";
import type { DataState } from "./data";
import { DragArea, DragRow } from "./drag";
import { type Library, visibleItems } from "./library";
import { Hit, Label, row, Tool, useUI } from "./ui";

function Activity({ running, waiting }: { running: number; waiting: number }) {
  const { colors: c } = useUI();
  return (
    <>
      {waiting > 0 && (
        <View style={{ ...row, gap: 3 }} accessibilityLabel={`${waiting} need input`}>
          <Icon name="MessageCircleQuestion" size={15} color={c.statusWarning} />
          <Label size={12} color={c.statusWarning}>
            {waiting}
          </Label>
        </View>
      )}
      {running > 0 && (
        <View style={{ ...row, gap: 3 }} accessibilityLabel={`${running} running`}>
          <Icon name="Activity" size={15} color={c.statusSuccess} />
          <Label size={12} color={c.statusSuccess}>
            {running}
          </Label>
        </View>
      )}
    </>
  );
}
interface Props {
  lib: Library;
  data: DataState;
  actions: Actions;
  sidebar?: PluginSidebarViewProps | undefined;
  matches: ReadonlySet<string> | null;
  online: boolean;
  select: string[] | null;
  onSelect: (item: string) => void;
  onOpen: (item: string) => void;
}
export function Tree({ lib, data, actions, sidebar, matches, online, select, onSelect, onOpen }: Props) {
  const { colors: c, compact, dense, showKeys } = useUI();
  const { org, hostId } = lib;
  const local = hostId === data.local;
  const edit = local && actions.enabled;
  const badgeStyle = { backgroundColor: c.surface2, paddingVertical: 2, paddingHorizontal: 5, borderRadius: 5, flexShrink: 1 };
  const { device } = data;
  const settings = device.status === "ready" ? device : null;
  function disclosure(key: string, fallback: boolean) {
    const id = JSON.stringify([sidebar ? "tree" : "page", hostId, key]);
    const expanded = settings?.values.expanded[id] ?? fallback;
    return {
      expanded,
      toggle: () => {
        if (settings)
          void settings.save({ ...settings.values, expanded: { ...settings.values.expanded, [id]: !expanded } }, settings.revision);
      },
    };
  }
  const workspaces = data.workspaces
    .filter((w) => w.hostId === hostId && !w.background)
    .sort((a, b) => (b.lastPromptAt ?? b.createdAt ?? "").localeCompare(a.lastPromptAt ?? a.createdAt ?? ""));
  const agents = data.agents.filter((a) => a.hostId === hostId);
  const projectBranches = !sidebar && lib.projects.some((project) => lib.members(`p:${project.id}`).length);
  function agentRow(a: PluginAgentSnapshot) {
    if (!sidebar) return null;
    return (
      <Hit
        label={`Open ${a.title ?? a.provider}`}
        key={a.id}
        onPress={() => sidebar.navigation.openAgent(a.ref)}
        disabled={!online}
        selected={sidebar.active.agent?.key === a.ref.key}
        style={{ paddingHorizontal: 6, minHeight: compact ? 40 : 30 }}
      >
        <Icon
          name={a.status === "running" ? "Activity" : "Bot"}
          size={14}
          color={a.status === "running" ? c.statusSuccess : c.foregroundMuted}
        />
        <Label size={13} lines={1}>
          {a.title ?? a.provider}
        </Label>
      </Hit>
    );
  }
  function workspaceRow(ws: PluginWorkspaceSnapshot) {
    if (!sidebar) return null;
    const name = ws.name;
    const team = agents.filter((a) => a.workspaceId === ws.id);
    const { expanded, toggle } = disclosure(`w:${ws.id}`, false);
    return (
      <View key={ws.id}>
        <View style={{ ...row, gap: 0 }}>
          {team.length > 0 && <Tool icon={expanded ? "ChevronDown" : "ChevronRight"} label={`Agents in ${name}`} onPress={toggle} />}
          <Hit
            label={`Open ${name}`}
            onPress={() => sidebar.navigation.openWorkspace(ws.ref)}
            disabled={!online}
            selected={sidebar.active.workspace?.key === ws.ref.key}
            style={{ flex: 1, paddingHorizontal: 6, minHeight: compact ? 42 : dense ? 29 : 34 }}
          >
            <Icon name={ws.kind === "worktree" ? "GitBranch" : "PanelsTopLeft"} size={14} color={c.foregroundMuted} />
            <Label flex size={13} lines={1}>
              {name}
            </Label>
            {ws.indicator !== "done" && (
              <Icon
                name={ws.indicator === "running" ? "Activity" : ws.indicator === "failed" ? "CircleX" : "MessageCircle"}
                size={14}
                color={ws.indicator === "running" ? c.statusSuccess : ws.indicator === "failed" ? c.statusDanger : c.statusWarning}
              />
            )}
          </Hit>
        </View>
        {expanded && <View style={{ paddingLeft: 20 }}>{team.map(agentRow)}</View>}
      </View>
    );
  }
  function render(item: string, depth: number, shortcut = false): React.ReactNode {
    const p = lib.lookup.get(item);
    const name = lib.name(item);
    const opt = p ? org.projects[p.ref.id] : undefined;
    const awf = p && !sidebar ? lib.awfVersions?.get(p.ref.id) : undefined;
    const title = awf === undefined ? name : `${name}, AWF ${awf ?? "version unavailable"}`;
    const isFolder = !p;
    const { expanded, toggle } = disclosure((shortcut ? "favorite:" : "") + item, isFolder || !sidebar);
    const isOpen = expanded || !!matches;
    const items = shortcut ? [] : visibleItems(lib, item, !!sidebar).filter((id) => !matches || matches.has(id));
    const nested = p ? workspaces.filter((w) => w.projectId === p.ref.id) : [];
    const stats = lib.activity(item, !!sidebar);
    const selected = select?.includes(item) ?? false;
    const content = (
      <View style={{ ...row, flex: 1, gap: 2 }}>
        {select && p && (
          <Tool label={`Select ${name}`} active={selected} icon={selected ? "SquareCheck" : "Square"} onPress={() => onSelect(item)} />
        )}
        {projectBranches && p && (
          <View style={{ width: compact ? 38 : 32 }}>
            {items.length > 0 && (
              <Tool
                label={`${isOpen ? "Collapse" : "Expand"} children of ${name}`}
                icon={isOpen ? "ChevronDown" : "ChevronRight"}
                disabled={!!matches}
                onPress={toggle}
              />
            )}
          </View>
        )}
        <Hit
          label={(isFolder || sidebar ? (isOpen ? "Collapse " : "Expand ") : "View ") + title}
          onPress={isFolder || sidebar ? toggle : select ? () => onSelect(item) : () => onOpen(item)}
          selected={selected}
          style={{
            flex: 1,
            minHeight: sidebar ? (compact ? 42 : dense ? 32 : 38) : compact ? 56 : dense ? 46 : 60,
            paddingHorizontal: sidebar ? 4 : 8,
            gap: sidebar ? 6 : 11,
          }}
        >
          {(sidebar || isFolder) && <Icon name={isOpen ? "ChevronDown" : "ChevronRight"} color={c.foregroundMuted} size={14} />}
          {p ? (
            opt?.icon || opt?.color ? (
              <View
                style={{
                  width: sidebar ? 22 : 34,
                  height: sidebar ? 22 : 34,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 8,
                  backgroundColor: c.surface2,
                }}
              >
                <Icon name={opt.icon ?? "Layers"} size={sidebar ? 16 : 21} color={opt.color ?? c.foreground} />
              </View>
            ) : (
              <ProjectIcon project={p.ref} size={sidebar ? 21 : 32} displayName={name} />
            )
          ) : (
            <Icon name={isOpen ? "FolderOpen" : "Folder"} color={c.foregroundMuted} size={sidebar ? 17 : 20} />
          )}
          <View style={{ flex: 1, gap: 3 }}>
            <View style={{ ...row, gap: 6, flexWrap: awf === undefined ? "nowrap" : "wrap" }}>
              <Label size={sidebar ? 14 : 15} weight={sidebar && p ? "500" : "600"} lines={1}>
                {name}
              </Label>
              {opt?.key && showKeys && (
                <View style={badgeStyle}>
                  <Label size={11} weight="600" muted lines={1}>
                    {opt.key}
                  </Label>
                </View>
              )}
              {opt?.hidden && <Icon name="EyeOff" size={14} color={c.foregroundMuted} />}
              {awf !== undefined && (
                <View style={badgeStyle}>
                  <Label size={11} weight="600" color={awf === null ? c.statusWarning : c.foreground} lines={1}>
                    AWF {awf ?? "?"}
                  </Label>
                </View>
              )}
            </View>
            {!sidebar && p && !dense && (
              <Label muted size={12} lines={1}>
                {compact ? p.rootPath.split(/[\\/]/).slice(-2).join("/") : p.rootPath}
              </Label>
            )}
          </View>
          <Activity {...stats} />
          {!sidebar && !compact && p && nested.length > 0 && (
            <Label muted size={12}>
              {nested.length === 1 ? "1 workspace" : `${nested.length} workspaces`}
            </Label>
          )}
          {!p && !sidebar && (
            <Label size={12} muted>
              {lib.members(item).length}
            </Label>
          )}
        </Hit>
        {edit && !select && !shortcut && (
          <>
            {!sidebar && p && (
              <Tool
                label={(opt?.favorite ? "Unfavorite " : "Favorite ") + name}
                icon="Star"
                tone={opt?.favorite ? c.statusWarning : c.foregroundMuted}
                onPress={() => actions.patch([item], { favorite: !opt?.favorite })}
              />
            )}
            <Tool label={`Options for ${name}`} icon="Ellipsis" onPress={() => actions.open({ kind: "menu", item })} />
          </>
        )}
      </View>
    );
    return (
      <View key={item}>
        <View style={{ paddingLeft: Math.min(depth, sidebar ? 3 : 6) * (sidebar ? 10 : 17) }}>
          <View style={row}>
            {shortcut ? (
              content
            ) : (
              <DragRow id={item} label={name}>
                {content}
              </DragRow>
            )}
          </View>
          {isOpen && isFolder && items.length === 0 && (
            <View style={{ padding: 8, paddingLeft: sidebar ? 26 : 48 }}>
              <Label muted size={12}>
                Empty folder
              </Label>
            </View>
          )}
          {isOpen && sidebar && p && (
            <View style={{ marginLeft: 19, paddingLeft: 4, borderLeftWidth: 1, borderColor: c.border }}>
              {nested.map(workspaceRow)}
              <Hit
                label={`New workspace in ${name}`}
                onPress={() => sidebar.navigation.openProject(p.ref)}
                disabled={!online}
                style={{ paddingHorizontal: 7 }}
              >
                <Icon name="Plus" size={14} color={c.foregroundMuted} />
                <Label muted size={13}>
                  New workspace
                </Label>
              </Hit>
            </View>
          )}
        </View>
        {isOpen && items.map((child) => render(child, depth + 1))}
      </View>
    );
  }
  const favorites = lib.projects
    .filter((p) => org.projects[p.id]?.favorite && !org.projects[p.id]?.hidden)
    .sort((a, b) => a.name.localeCompare(b.name));
  const roots = visibleItems(lib, "", !!sidebar);
  return (
    <>
      {sidebar && favorites.length > 0 && (
        <View style={{ paddingBottom: 12, borderBottomWidth: 1, borderColor: c.border, marginBottom: 10 }}>
          <View style={{ ...row, paddingVertical: 6, paddingHorizontal: 7 }}>
            <Icon name="Star" size={14} color={c.statusWarning} />
            <Label muted weight="600" size={12}>
              Favorites
            </Label>
          </View>
          {favorites.map((p) => render(`p:${p.id}`, 0, true))}
        </View>
      )}
      <DragArea
        enabled={edit && !matches && !select}
        onDrop={actions.drop}
        canDrop={(item, target, placement) => lib.canDrop(item, target, placement, !!sidebar)}
      >
        {roots.filter((id) => !matches || matches.has(id)).map((id) => render(id, 0))}
      </DragArea>
      {!roots.length && !matches && (
        <View style={{ alignItems: "center", gap: 10, padding: 24 }}>
          <Icon name="Folders" size={26} color={c.foregroundMuted} />
          <Label muted>{sidebar ? "No visible projects" : "No projects yet"}</Label>
          {edit && !sidebar && <ButtonAdd onPress={() => actions.open({ kind: "add", item: "" })} />}
        </View>
      )}
    </>
  );
}
function ButtonAdd({ onPress }: { onPress: () => void }) {
  return (
    <Hit label="Register a directory" onPress={onPress}>
      <Label weight="500">Register a directory</Label>
    </Hit>
  );
}
