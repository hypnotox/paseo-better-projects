import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { normalizeWorkspaceText } from "paseo-plugin-core/contracts/better-projects";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { Organization, ProjectOptions } from "../shared/model";
import { prefixWorkspaceTitle } from "../shared/prefix";
import { AgentDefaults, PresetEditor } from "./editor/AgentDefaults";
import { applyPreset, editOrganization, openDraft, type Preset } from "./editor/draft";
import { Toggle } from "./editor/Toggle";
import { Button, Field, useUI } from "./ui";

// Wide dialogs size themselves to the content. The compact sheet keeps its
// action bar in view with a single SDK scroller for the fields above it.
function EditorBody({ children }: { children: ReactNode }) {
  const { compact } = useUI();
  return compact ? <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView> : children;
}

const tabs = ["General", "Agent defaults"] as const;
export type EditorState = {
  draft: ReturnType<typeof openDraft>;
  tab: (typeof tabs)[number];
  preset: Preset | null;
};

type EditorProps = {
  host: string;
  cwd: string | undefined;
  state: EditorState | undefined;
  onChange: (value: EditorState) => void;
  org: Organization;
  item: string;
  name: string;
  nameOf: (item: string) => string;
  canRename: boolean;
  onSave: (next: Organization, name: string) => void;
  onCancel: () => void;
  busy: boolean;
  stale: boolean;
};

export function Editor({ org, item, name, nameOf, canRename, onSave, onCancel, busy, stale, state, onChange, cwd, host }: EditorProps) {
  const { colors, compact } = useUI();
  const form: EditorState = state ?? { draft: openDraft(org, item, name), tab: "General", preset: null };
  const { draft, tab, preset } = form;
  const setDraft = (draft: EditorState["draft"]) => onChange({ ...form, draft });
  const setPreset = (preset: Preset | null) => onChange({ ...form, preset });
  const project = item.startsWith("p:");
  const editableName = canRename || !project;
  const savedName = editableName ? draft.name.trim() : name;
  const next = editOrganization(org, item, draft);
  const update = (patch: ProjectOptions) => setDraft({ ...draft, options: { ...draft.options, ...patch } });
  if (preset) {
    return (
      <EditorBody>
        <PresetEditor
          host={host}
          cwd={cwd}
          value={preset}
          setValue={setPreset}
          onCancel={() => setPreset(null)}
          onApply={(value) => onChange({ ...form, draft: applyPreset(draft, value), preset: null })}
        />
      </EditorBody>
    );
  }
  return (
    <View style={{ flexShrink: 1 }} pointerEvents={busy ? "none" : "auto"}>
      <EditorBody>
        <View style={{ gap: compact ? 14 : 22, paddingBottom: compact ? 14 : 22 }}>
          <View style={{ flexDirection: "row", padding: 3, backgroundColor: colors.surface2, borderRadius: 10 }}>
            {tabs.map((label) => (
              <Pressable
                key={label}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === label }}
                onPress={() => onChange({ ...form, tab: label })}
                style={{
                  flex: 1,
                  borderRadius: 7,
                  minHeight: 38,
                  justifyContent: "center",
                  backgroundColor: tab === label ? colors.surface0 : "transparent",
                }}
              >
                <Text
                  style={{
                    textAlign: "center",
                    fontSize: 14,
                    fontWeight: "600",
                    color: tab === label ? colors.foreground : colors.foregroundMuted,
                  }}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          {tab === "General" ? (
            <>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 14 }}>
                <View style={{ flexGrow: 3, flexBasis: 185 }}>
                  {editableName ? (
                    <Field
                      label={project ? "Project name" : "Folder name"}
                      value={draft.name}
                      onChangeText={(name) => setDraft({ ...draft, name })}
                    />
                  ) : (
                    <Text style={{ fontSize: 16, color: colors.foreground, fontWeight: "600" }}>{draft.name}</Text>
                  )}
                </View>
                {project && (
                  <View style={{ flexGrow: 1, flexBasis: 108 }}>
                    <Field
                      label="Project key"
                      value={draft.options.key ?? ""}
                      placeholder="e.g. PBP"
                      onChangeText={(key) => update({ key })}
                    />
                  </View>
                )}
              </View>
              {project && <ProjectFields options={draft.options} update={update} />}
            </>
          ) : (
            <AgentDefaults
              host={host}
              cwd={cwd}
              org={next}
              nameOf={nameOf}
              item={item}
              value={draft.options.defaults ?? {}}
              onChange={(defaults) => update({ defaults })}
              onEdit={setPreset}
            />
          )}
        </View>
      </EditorBody>
      {!savedName && <Text style={{ color: colors.statusDanger }}>Enter a name on the General tab.</Text>}
      <View
        style={{
          flexDirection: "row",
          justifyContent: "flex-end",
          flexWrap: "wrap",
          gap: 10,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          paddingTop: 16,
        }}
      >
        <Button label="Cancel" variant="quiet" onPress={onCancel} disabled={busy} />
        <Button
          label={busy ? "Saving…" : "Save changes"}
          variant="primary"
          disabled={busy || stale || !savedName}
          onPress={() => onSave(next, savedName)}
        />
      </View>
    </View>
  );
}

const icons = ["Layers", "Code", "Box", "Palette", "Database", "Rocket"];
const palette = [
  ["Theme", undefined],
  ["Blue", "#357CE4"],
  ["Violet", "#9062D9"],
  ["Rose", "#D04A77"],
  ["Orange", "#CE701C"],
  ["Green", "#24936F"],
] as const;

function ProjectFields({ options, update }: { options: ProjectOptions; update: (patch: ProjectOptions) => void }) {
  const { colors } = useUI();
  const title = { color: colors.foreground, fontSize: 13, fontWeight: "500" } as const;
  const choice = (selected: boolean) =>
    ({
      height: 40,
      width: 40,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 10,
      borderWidth: selected ? 2 : 1,
      borderColor: selected ? colors.foreground : colors.border,
      backgroundColor: colors.surface1,
    }) as const;
  const key = normalizeWorkspaceText(options.key);
  return (
    <>
      <Text style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 18 }}>
        {key
          ? `Titled workspaces are prefixed in Paseo as ${prefixWorkspaceTitle("Design sidebar", key)}.`
          : "Set a project key to prefix titled workspaces in Paseo."}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 18 }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 265, gap: 9 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Text style={title}>Icon</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => update({ icon: undefined, color: undefined })}
              disabled={!options.icon && !options.color}
              hitSlop={8}
            >
              <Text
                style={{
                  ...title,
                  color: colors.foregroundMuted,
                  textDecorationLine: options.icon || options.color ? "underline" : "none",
                }}
              >
                {options.icon || options.color ? "Use Paseo icon" : "Paseo default"}
              </Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
            {icons.map((icon) => {
              const selected = (options.icon ?? (options.color ? "Layers" : undefined)) === icon;
              return (
                <Pressable
                  key={icon}
                  accessibilityRole="radio"
                  accessibilityLabel={icon}
                  accessibilityState={{ checked: selected }}
                  onPress={() => update({ icon })}
                  style={choice(selected)}
                >
                  <Icon name={icon} color={selected ? (options.color ?? colors.foreground) : colors.foregroundMuted} size={19} />
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 265, gap: 9 }}>
          <Text style={title}>Color</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
            {palette.map(([label, color]) => {
              const selected = options.color === color;
              return (
                <Pressable
                  key={label}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  accessibilityState={{ checked: selected }}
                  onPress={() => update({ color })}
                  style={choice(selected)}
                >
                  {color ? (
                    <View style={{ width: 21, height: 21, borderRadius: 11, backgroundColor: color }} />
                  ) : (
                    <Icon name="CircleDashed" size={21} color={colors.foregroundMuted} />
                  )}
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
      <View style={{ gap: 12, paddingTop: 15, borderTopColor: colors.border, borderTopWidth: 1 }}>
        <Toggle
          label="Favorite"
          hint="Show in Favorites even when its parent is collapsed."
          value={!!options.favorite}
          onChange={(favorite) => update({ favorite })}
        />
        <Toggle
          label="Hide in Better Projects sidebar"
          hint="Still appears in the sidebar when an agent needs input."
          value={!!options.hidden}
          onChange={(hidden) => update({ hidden })}
        />
      </View>
    </>
  );
}
