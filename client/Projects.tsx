import type { PluginScreenProps, PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { View } from "react-native";
import { workspaceName } from "../shared/model";
import { useActions } from "./actions";
import { pendingRequests } from "./attention";
import { Detail } from "./Detail";
import { Data, type DataState } from "./data";
import { Toggle } from "./editor/Toggle";
import { Tree } from "./Tree";
import { Button, Hit, Label, Notice, row, Title, Tool, UIContext, useUI, wrap } from "./ui";

interface SurfaceProps {
  data: DataState;
  screen?: PluginScreenProps;
  sidebar?: PluginSidebarViewProps;
}
export function Projects(props: PluginScreenProps) {
  return (
    <Data key={props.host.id} selectedHost={props.host.id}>
      {(data) => <Surface data={data} screen={props} />}
    </Data>
  );
}
export function Sidebar(props: PluginSidebarViewProps) {
  return <Data>{(data) => <Surface data={data} sidebar={props} />}</Data>;
}
function Surface(props: SurfaceProps) {
  const shell = props.screen ?? props.sidebar;
  const { device, settings } = props.data;
  const prefs = device.status === "ready" ? device.values : null;
  if (!shell) return null;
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
        <Browser {...props} />
      )}
    </UIContext.Provider>
  );
}
function Browser({ data, screen, sidebar }: SurfaceProps) {
  const { colors: c, compact } = useUI();
  const [selected, setSelected] = useState<string[] | null>(null);
  const [query, setQuery] = useState("");
  const [adoptersOnly, setAdoptersOnly] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [detail, setDetail] = useState<{ host: string; item: string } | null>(null);
  const [prefs, setPrefs] = useState(false);
  const actions = useActions(data, () => setSelected(null));
  const { device, libraries, local } = data;
  const source = detail && libraries.find((x) => x.host.serverId === detail.host);
  const editing = source && detail && source.lib.lookup.has(detail.item);
  const search = query.trim().toLowerCase();
  const waiting = pendingRequests(data.workspaces, data.agents);
  const loadingAwf = adoptersOnly && libraries.some(({ lib }) => lib.projects.length > 0 && lib.awfVersions === undefined);
  const incompleteAwf =
    adoptersOnly &&
    libraries
      .filter(({ lib }) => lib.projects.some((project) => lib.awfVersions === null || lib.awfVersions?.get(project.id) === null))
      .map(({ host }) => host.label);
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
      <ScrollView
        key={editing ? "detail" : "list"}
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: sidebar ? 10 : compact ? 14 : 32,
          paddingTop: sidebar ? 6 : compact ? 12 : 28,
          paddingBottom: 48,
        }}
      >
        <View style={{ alignSelf: "center", width: "100%", maxWidth: editing ? 840 : 920, gap: sidebar ? 10 : 18 }}>
          {data.identityError && <Notice danger text={data.identityError} />}
          {device.status === "ready"
            ? device.saveError && <Notice danger text={device.saveError} />
            : device.status !== "loading" && <Notice danger text={device.error} />}
          {editing && screen ? (
            <>
              <View style={row}>
                <Tool icon="ArrowLeft" label="Back to projects" onPress={() => setDetail(null)} />
                <Title>Project details</Title>
              </View>
              <Detail data={data} lib={source.lib} item={detail.item} actions={actions} navigation={screen.navigation} />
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
                    <Hit
                      label="AWF adopters"
                      selected={adoptersOnly}
                      onPress={() => setAdoptersOnly(!adoptersOnly)}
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
              {sidebar && waiting.length > 0 && (
                <View style={{ gap: 2, padding: 8, backgroundColor: c.surface1, borderRadius: 10 }}>
                  <View style={row}>
                    <Icon name="MessageCircleQuestion" size={15} color={c.statusWarning} />
                    <Label size={13} weight="600">
                      Needs input · {waiting.length}
                    </Label>
                  </View>
                  {waiting.map((request) => {
                    const ws = request.workspace;
                    const owner = libraries.find((x) => x.host.serverId === request.hostId);
                    const host = owner?.host;
                    const options = ws?.projectId ? owner?.lib.org.projects[ws.projectId] : undefined;
                    const title = request.agent
                      ? (request.agent.title ?? request.agent.provider)
                      : workspaceName(request.workspace.name, options);
                    return (
                      <Hit
                        label={`Open ${title}`}
                        key={request.agent ? `a:${request.agent.ref.key}` : `w:${request.workspace.ref.key}`}
                        onPress={() =>
                          request.agent
                            ? sidebar.navigation.openAgent(request.agent.ref)
                            : sidebar.navigation.openWorkspace(request.workspace.ref)
                        }
                        disabled={host?.status !== "online"}
                        style={{ padding: 6 }}
                      >
                        <View style={{ flex: 1, gap: 3 }}>
                          <Label lines={1}>{title}</Label>
                          <Label muted size={12} lines={1}>
                            {[ws?.projectDisplayName, host?.label].filter(Boolean).join(" · ")}
                          </Label>
                        </View>
                        <Icon name="ArrowUpRight" color={c.foregroundMuted} size={15} />
                      </Hit>
                    );
                  })}
                </View>
              )}
              {incompleteAwf && incompleteAwf.length > 0 && (
                <Notice text={`Some AWF versions are unavailable on ${incompleteAwf.join(", ")}.`} />
              )}
              {loadingAwf && <Label muted>Checking AWF versions…</Label>}
              {!matching.length && !loadingAwf && (
                <View style={{ paddingVertical: 48, gap: 12, alignItems: "center" }}>
                  <Icon name="Search" size={28} color={c.foregroundMuted} />
                  <Label weight="600">
                    {adoptersOnly ? "No matching AWF adopters" : search ? "No matching projects" : "No connected hosts"}
                  </Label>
                  {adoptersOnly && <Button label="Clear AWF filter" onPress={() => setAdoptersOnly(false)} />}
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
                        sidebar={sidebar}
                        matches={results?.items ?? null}
                        online={online}
                        select={own ? selected : null}
                        onSelect={(item) =>
                          setSelected((prev) => (prev?.includes(item) ? prev.filter((id) => id !== item) : [...(prev ?? []), item]))
                        }
                        onOpen={(item) => setDetail({ host: lib.hostId, item })}
                      />
                    </View>
                  </View>
                );
              })}
            </>
          )}
        </View>
      </ScrollView>
      {((selected && !editing) || actions.message) && (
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
          {!editing && bulk}
          {actions.message}
        </View>
      )}
      {actions.modal}
    </>
  );
}
