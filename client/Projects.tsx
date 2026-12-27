import type { PluginHostProps, PluginPopoverProps, PluginScreenProps, PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { awfVersionsDirectory } from "paseo-plugin-core/contracts/awf";
import { type ReactNode, useRef, useState, useSyncExternalStore } from "react";
import { type ScrollView as NativeScrollView, View } from "react-native";
import { useActions } from "./actions";
import { awfFilter } from "./awf";
import { Detail } from "./Detail";
import { Data, type DataState } from "./data";
import { Toggle } from "./editor/Toggle";
import { Sessions } from "./Sessions";
import { Tree } from "./Tree";
import { Button, Hit, Label, Notice, row, Title, Tool, UIContext, useUI, wrap } from "./ui";
import { WorkspaceMenu } from "./WorkspaceMenu";

export const viewId = "projects";
type SidebarProps = PluginSidebarViewProps & Pick<PluginScreenProps, "openScreen">;
interface BrowserProps {
  data: DataState;
  screen?: PluginScreenProps;
  sidebar?: SidebarProps;
}
export function Projects(props: PluginScreenProps) {
  const directory = awfVersionsDirectory();
  const providers = useSyncExternalStore(directory.subscribe, directory.read);
  return (
    <Data providers={providers} key={props.host.id} selectedHost={props.host.id}>
      {(data) => (
        <Surface data={data} shell={props}>
          <Browser data={data} screen={props} />
        </Surface>
      )}
    </Data>
  );
}
export function Sidebar(props: SidebarProps) {
  return (
    <Data>
      {(data) => (
        <Surface data={data} shell={props}>
          <Browser data={data} sidebar={props} />
        </Surface>
      )}
    </Data>
  );
}
export function WorkspacePicker(props: PluginPopoverProps) {
  return (
    <Data key={props.host.id} selectedHost={props.host.id}>
      {(data) => (
        <Surface data={data} shell={props}>
          <WorkspaceMenu data={data} close={props.close} />
        </Surface>
      )}
    </Data>
  );
}
function Surface({ data, shell, children }: { data: DataState; shell: Pick<PluginHostProps, "theme" | "layout">; children: ReactNode }) {
  const { device, settings } = data;
  const prefs = device.status === "ready" ? device.values : null;
  return (
    <UIContext.Provider
      value={{ colors: shell.theme.colors, compact: shell.layout.compact, dense: prefs?.dense ?? false, showKeys: prefs?.showKeys ?? true }}
    >
      {settings.status === "loading" || device.status === "loading" ? (
        <View style={{ padding: 20 }}>
          <Label muted>Loading projects…</Label>
        </View>
      ) : settings.status !== "ready" ? (
        <View style={{ gap: 10, padding: 12 }}>
          <Notice danger text={settings.error} />
          <Button label="Retry" onPress={() => void settings.reload()} />
        </View>
      ) : (
        children
      )}
    </UIContext.Provider>
  );
}
function Browser({ data, screen, sidebar }: BrowserProps) {
  const { colors: c, compact } = useUI();
  const [selected, setSelected] = useState<string[] | null>(null);
  const [query, setQuery] = useState("");
  const [filterRequested, setFilterRequested] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [detail, setDetail] = useState<{ serverId: string; projectId: string } | null>(null);
  const viewport = useRef<NativeScrollView>(null);
  const [dragging, setDragging] = useState(false);
  const [prefs, setPrefs] = useState(false);
  const actions = useActions(data, () => setSelected(null));
  const { device, libraries, local } = data;
  const { hasAwf, adoptersOnly, loadingAwf, incompleteAwf } = awfFilter(libraries, filterRequested);
  if (!hasAwf && filterRequested) setFilterRequested(false);
  const { serverId, projectId } = detail ?? screen?.params ?? {};
  const item = `p:${projectId}`;
  const source = projectId && libraries.find(({ lib }) => lib.hostId === serverId && lib.lookup.has(item));
  const search = query.trim().toLowerCase();
  const matching = libraries
    .map((entry) => ({
      ...entry,
      results: entry.lib.search(entry.host.label.toLowerCase().includes(search) ? "" : search, adoptersOnly),
    }))
    .filter(({ results }) => !results || results.items.size > 0);
  const main = libraries.find((x) => x.host.serverId === local);
  const bulk = selected && (
    <View style={{ ...wrap, width: "100%", maxWidth: 920, justifyContent: "space-between" }}>
      <View style={{ ...row, flexGrow: 1, justifyContent: "space-between" }}>
        <Label muted>{selected.length ? `${selected.length} selected` : "Select projects to update together."}</Label>
        <Button label="Cancel" variant="quiet" onPress={() => setSelected(null)} />
      </View>
      {selected.length > 0 && (
        <View style={{ ...wrap, maxWidth: "100%", justifyContent: "space-between", ...(compact ? { width: "100%" } : {}) }}>
          <Button label="Move" icon={compact ? "" : "FolderInput"} onPress={() => actions.open({ kind: "move", items: selected })} />
          <Button label="Hide" icon={compact ? "" : "EyeOff"} onPress={() => actions.patch(selected, { hidden: true })} />
          <Button label="Show" icon={compact ? "" : "Eye"} onPress={() => actions.patch(selected, { hidden: false })} />
          <Button label="Favorite" icon={compact ? "" : "Star"} onPress={() => actions.patch(selected, { favorite: true })} />
        </View>
      )}
    </View>
  );
  return (
    <>
      {sidebar && (
        <>
          <Sessions data={data} sidebar={sidebar} />
          <View style={{ ...row, paddingHorizontal: 10, minHeight: compact ? 42 : 34 }}>
            <Icon name="FolderTree" size={14} color={c.foregroundMuted} />
            <Label weight="600">Projects</Label>
          </View>
        </>
      )}
      <ScrollView
        ref={viewport}
        scrollEnabled={!dragging}
        key={source ? JSON.stringify([serverId, projectId]) : "list"}
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: sidebar ? 10 : compact ? 14 : 32,
          paddingTop: sidebar ? 0 : compact ? 12 : 28,
          paddingBottom: 48,
        }}
      >
        <View style={{ alignSelf: "center", width: "100%", maxWidth: source ? 840 : 920, gap: sidebar ? 10 : 18 }}>
          {data.identityError && <Notice danger text={data.identityError} />}
          {device.status === "ready"
            ? device.saveError && <Notice danger text={device.saveError} />
            : device.status !== "loading" && <Notice danger text={device.error} />}
          {source && screen ? (
            <>
              <View style={row}>
                <Tool
                  icon="ArrowLeft"
                  label="Back to projects"
                  onPress={() => (detail ? setDetail(null) : screen.openScreen({ screenId: viewId }))}
                />
                <Title>Project details</Title>
              </View>
              <Detail data={data} lib={source.lib} item={item} actions={actions} navigation={screen.navigation} />
            </>
          ) : (
            <>
              {screen && (
                <>
                  <View style={wrap}>
                    <Title>Projects</Title>
                    <Tool icon="SlidersHorizontal" label="Display options" active={prefs} onPress={() => setPrefs(!prefs)} />
                    {actions.enabled && (
                      <Button label="Add project" icon="Plus" variant="primary" onPress={() => actions.open({ kind: "add", item: "" })} />
                    )}
                  </View>
                  {prefs && device.status === "ready" && (
                    <View style={{ gap: 4, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: c.border }}>
                      <Label weight="600">On this device</Label>
                      <Toggle
                        label="Compact rows"
                        value={device.values.dense}
                        onChange={(dense) => void device.save({ ...device.values, dense }, device.revision)}
                      />
                      <Toggle
                        label="Show project keys"
                        value={device.values.showKeys}
                        onChange={(showKeys) => void device.save({ ...device.values, showKeys }, device.revision)}
                      />
                    </View>
                  )}
                  <View style={wrap}>
                    <View
                      style={{
                        ...row,
                        flex: 1,
                        minWidth: compact ? "100%" : 215,
                        paddingHorizontal: 12,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: searchFocused ? c.accent : c.border,
                        backgroundColor: c.surface1,
                        minHeight: 40,
                      }}
                    >
                      <Icon name="Search" size={16} color={c.foregroundMuted} />
                      <TextInput
                        value={query}
                        autoCapitalize="none"
                        autoCorrect={false}
                        onChangeText={setQuery}
                        onFocus={() => setSearchFocused(true)}
                        onBlur={() => setSearchFocused(false)}
                        accessibilityLabel="Search projects"
                        placeholder={compact ? "Search projects" : "Search by project, key, path or host"}
                        placeholderTextColor={c.foregroundMuted}
                        style={{ color: c.foreground, fontSize: 14, flex: 1, minWidth: 0, minHeight: 38, outlineWidth: 0 }}
                      />
                      {!!query && <Tool icon="X" label="Clear search" onPress={() => setQuery("")} />}
                    </View>
                    {hasAwf && (
                      <Hit
                        label="AWF adopters"
                        selected={adoptersOnly}
                        onPress={() => setFilterRequested(!adoptersOnly)}
                        style={{ minHeight: 40, paddingHorizontal: 10, borderWidth: 1, borderColor: adoptersOnly ? c.accent : c.border }}
                      >
                        <Icon
                          name={adoptersOnly ? "Check" : "ListFilter"}
                          size={16}
                          color={adoptersOnly ? c.foreground : c.foregroundMuted}
                        />
                        <Label size={13} weight="500">
                          AWF adopters
                        </Label>
                      </Hit>
                    )}
                    {main && actions.enabled && (
                      <>
                        <Tool icon="FolderPlus" label="New folder" onPress={() => actions.open({ kind: "folder", item: "" })} />
                        <Tool icon="ArrowDownUp" label="Sort projects" onPress={() => actions.open({ kind: "sort", item: "" })} />
                        <Tool
                          icon={selected ? "X" : "ListChecks"}
                          label={selected ? "Cancel selection" : "Select projects"}
                          active={!!selected}
                          onPress={() => setSelected(selected ? null : [])}
                        />
                      </>
                    )}
                  </View>
                </>
              )}
              {incompleteAwf.length > 0 && <Notice text={`Some AWF versions are unavailable on ${incompleteAwf.join(", ")}.`} />}
              {loadingAwf && <Label muted>Checking AWF versions…</Label>}
              {!matching.length && !loadingAwf && (
                <View style={{ paddingVertical: 48, gap: 12, alignItems: "center" }}>
                  <Icon name="Search" size={28} color={c.foregroundMuted} />
                  <Label weight="600">
                    {adoptersOnly ? "No matching AWF adopters" : search ? "No matching projects" : "No connected hosts"}
                  </Label>
                  {adoptersOnly && <Button label="Clear AWF filter" onPress={() => setFilterRequested(false)} />}
                  {!!search && <Button label="Clear search" onPress={() => setQuery("")} />}
                </View>
              )}
              {matching.map(({ lib, host, unavailable, results }) => {
                const online = host.status === "online";
                const own = host.serverId === local;
                return (
                  <View key={host.serverId} style={{ gap: 6 }}>
                    <View style={{ ...row, paddingHorizontal: sidebar ? 5 : 3 }}>
                      <Icon name="Server" size={14} color={c.foregroundMuted} />
                      <Label size={13} weight="600" muted flex lines={1}>
                        {host.label}
                      </Label>
                      {!online && (
                        <Label muted size={12}>
                          {host.status}
                        </Label>
                      )}
                      {screen && (
                        <Label muted size={12}>
                          {!own ? "Remote · " : ""}
                          {results ? `${results.count} of ` : ""}
                          {lib.projects.length} {lib.projects.length === 1 ? "project" : "projects"}
                        </Label>
                      )}
                      {sidebar && own && actions.enabled && (
                        <>
                          <Tool label="New folder" icon="FolderPlus" onPress={() => actions.open({ kind: "folder", item: "" })} />
                          <Tool label="Sort projects" icon="ArrowDownUp" onPress={() => actions.open({ kind: "sort", item: "" })} />
                        </>
                      )}
                    </View>
                    <View
                      style={
                        sidebar
                          ? {}
                          : {
                              borderColor: c.border,
                              borderWidth: 1,
                              borderRadius: 14,
                              paddingHorizontal: compact ? 3 : 10,
                              paddingVertical: 6,
                            }
                      }
                    >
                      {unavailable && <Notice text="Could not refresh this host’s organization. The list may be out of date." />}
                      <Tree
                        lib={lib}
                        data={data}
                        actions={actions}
                        sidebar={sidebar && { navigation: sidebar.navigation, viewport, onDragging: setDragging }}
                        matches={results?.items ?? null}
                        online={online}
                        select={own ? selected : null}
                        onSelect={(item) =>
                          setSelected((prev) => (prev?.includes(item) ? prev.filter((id) => id !== item) : [...(prev ?? []), item]))
                        }
                        onOpen={(projectId) => {
                          const params = { serverId: lib.hostId, projectId };
                          if (!sidebar) return setDetail(params);
                          sidebar.openScreen({ screenId: viewId, params });
                          sidebar.dismiss();
                        }}
                      />
                    </View>
                  </View>
                );
              })}
            </>
          )}
        </View>
      </ScrollView>
      {((selected && !source) || actions.message) && (
        <View
          style={{
            borderTopWidth: 1,
            borderTopColor: c.border,
            backgroundColor: c.surface1,
            paddingHorizontal: sidebar ? 8 : 14,
            paddingVertical: 10,
            alignItems: "center",
            gap: 6,
          }}
        >
          {!source && bulk}
          {actions.message}
        </View>
      )}
      {actions.modal}
    </>
  );
}
