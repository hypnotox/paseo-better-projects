import { usePaseo } from "@getpaseo/plugin/client";
import { Icon, ProjectIcon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { type TextInput as NativeTextInput, View } from "react-native";
import type { DataState } from "./data";
import { workspaceRows } from "./library";
import { Hit, Label, Notice, row, Tool, useUI } from "./ui";

export function WorkspaceMenu({ data, close }: { data: DataState; close: () => void }) {
  const paseo = usePaseo();
  const { colors: c, compact, dense, showKeys } = useUI();
  const [query, setQuery] = useState("");
  const input = useRef<NativeTextInput>(null);
  useEffect(() => {
    if (compact) return;
    // Paseo 0.22.4 dismisses the keyboard again 150 ms after opening a popover.
    const timer = setTimeout(() => input.current?.focus(), 180);
    return () => clearTimeout(timer);
  }, [compact]);
  const search = query.trim().toLowerCase();
  const groups = data.libraries
    .filter(({ host }) => host.status === "online")
    .map(({ lib, host, unavailable }) => ({
      host,
      lib,
      unavailable,
      rows: workspaceRows(lib, host.label.toLowerCase().includes(search) ? "" : search),
    }))
    .filter(({ rows }) => rows.length > 0);

  return (
    <View style={{ padding: 8, gap: 6 }}>
      <View style={{ ...row, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: c.border }}>
        <Icon name="Search" size={16} color={c.foregroundMuted} />
        <TextInput
          accessibilityLabel="Search projects"
          placeholder="Search projects"
          placeholderTextColor={c.foregroundMuted}
          autoCapitalize="none"
          autoCorrect={false}
          ref={input}
          value={query}
          onChangeText={setQuery}
          style={{ flex: 1, minWidth: 0, minHeight: 38, fontSize: 14, color: c.foreground, outlineWidth: 0 }}
        />
        {!!query && <Tool icon="X" label="Clear search" onPress={() => setQuery("")} />}
      </View>
      <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
        {!groups.length && <Label muted>{search ? "No matching projects" : "No visible projects on connected hosts"}</Label>}
        {groups.map(({ host, lib, unavailable, rows }) => (
          <View key={host.serverId}>
            {data.libraries.length > 1 && (
              <Label muted weight="600" size={13}>
                {host.label}
              </Label>
            )}
            {unavailable && <Notice text="Could not refresh this host’s organization. The list may be out of date." />}
            {rows.map(({ item, depth }) => {
              const project = lib.lookup.get(item);
              const name = lib.name(item);
              const paddingLeft = 8 + Math.min(depth, 6) * 14;
              if (!project)
                return (
                  <View key={item} style={{ ...row, paddingLeft, minHeight: 32 }}>
                    <Icon name="FolderOpen" color={c.foregroundMuted} size={16} />
                    <Label muted size={13} weight="600" lines={1}>
                      {name}
                    </Label>
                  </View>
                );
              const options = lib.org.projects[project.ref.id];
              return (
                <Hit
                  key={item}
                  label={`New workspace in ${name}`}
                  style={{ paddingLeft, paddingRight: 8, minHeight: compact ? 44 : dense ? 32 : 38 }}
                  onPress={() => {
                    close();
                    paseo.projects.ref(project.ref).open();
                  }}
                >
                  {options?.icon || options?.color ? (
                    <Icon name={options.icon ?? "Layers"} color={options.color ?? c.foreground} size={18} />
                  ) : (
                    <ProjectIcon project={project.ref} size={20} displayName={name} />
                  )}
                  <Label flex weight="500" lines={1}>
                    {name}
                  </Label>
                  {showKeys && options?.key && (
                    <Label muted size={12} lines={1}>
                      {options.key}
                    </Label>
                  )}
                </Hit>
              );
            })}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
