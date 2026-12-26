import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, ProjectIcon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import type { Actions } from "./actions";
import type { DataState } from "./data";
import { disclosure } from "./disclosure";
import { DragArea, DragHit, DragRow, type DragScroll } from "./drag";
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
  sidebar?: (Pick<PluginSidebarViewProps, "navigation"> & DragScroll) | undefined;
  matches: ReadonlySet<string> | null;
  online: boolean;
  select: string[] | null;
  onSelect: (item: string) => void;
  onOpen: (projectId: string) => void;
}
export function Tree({ lib, data, actions, sidebar, matches, online, select, onSelect, onOpen }: Props) {
  const { colors: c, compact, dense, showKeys } = useUI();
  const { org, hostId } = lib;
  const local = hostId === data.local;
  const edit = local && actions.enabled;
  const badgeStyle = { backgroundColor: c.surface2, paddingVertical: 2, paddingHorizontal: 5, borderRadius: 5, flexShrink: 1 };
  const projectBranches = lib.projects.some((project) => lib.members(`p:${project.id}`).length);
  function render(item: string, depth: number, shortcut = false): React.ReactNode {
    const p = lib.lookup.get(item);
    const name = lib.name(item);
    const opt = p ? org.projects[p.ref.id] : undefined;
    const awf = p && !sidebar ? lib.awfVersions?.get(p.ref.id) : undefined;
    const title = awf === undefined ? name : `${name}, AWF ${awf ?? "version unavailable"}`;
    const isFolder = !p;
    const { expanded, toggle } = disclosure(data.device, !!sidebar, hostId, item, isFolder || !sidebar);
    const isOpen = expanded || !!matches;
    const items = shortcut ? [] : visibleItems(lib, item, !!sidebar).filter((id) => !matches || matches.has(id));
    const count =
      !sidebar && p ? data.workspaces.filter((w) => w.hostId === hostId && !w.background && w.projectId === p.ref.id).length : 0;
    const stats = lib.activity(item, !!sidebar);
    const selected = select?.includes(item) ?? false;
    const content = (
      <View style={{ ...row, flex: 1, gap: 2 }}>
        {select && p && (
          <Tool label={`Select ${name}`} active={selected} icon={selected ? "SquareCheck" : "Square"} onPress={() => onSelect(item)} />
        )}
        {projectBranches && p && !shortcut && (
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
        <DragHit
          item={sidebar && !shortcut ? item : null}
          label={(isFolder ? (isOpen ? "Collapse " : "Expand ") : "View ") + title}
          onPress={!p ? toggle : select ? () => onSelect(item) : () => onOpen(p.ref.id)}
          selected={selected}
          style={{
            flex: 1,
            minHeight: sidebar ? (compact ? 42 : dense ? 32 : 38) : compact ? 56 : dense ? 46 : 60,
            paddingHorizontal: sidebar ? 4 : 8,
            gap: sidebar ? 6 : 11,
          }}
        >
          {isFolder && (
            <View style={sidebar && projectBranches ? { width: compact ? 34 : 28, alignItems: "center" } : undefined}>
              <Icon name={isOpen ? "ChevronDown" : "ChevronRight"} color={c.foregroundMuted} size={14} />
            </View>
          )}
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
          {!sidebar && !compact && p && count > 0 && (
            <Label muted size={12}>
              {count === 1 ? "1 workspace" : `${count} workspaces`}
            </Label>
          )}
          {!p && !sidebar && (
            <Label size={12} muted>
              {lib.members(item).length}
            </Label>
          )}
        </DragHit>
        {sidebar && p && (
          <Tool icon="Plus" label={`New workspace in ${name}`} onPress={() => sidebar.navigation.openProject(p.ref)} disabled={!online} />
        )}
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
        <View style={{ paddingLeft: Math.min(depth, sidebar ? 3 : 6) * (sidebar ? 14 : 17) }}>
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
        scroll={sidebar}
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
