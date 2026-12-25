import { Icon } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type DefaultsSource, resolveDefaults } from "../../shared/defaults";
import type { Defaults, Organization, Profile } from "../../shared/model";
import { Button, Field, Hit, Tool, useUI } from "../ui";
import type { Preset } from "./draft";
import { Toggle } from "./Toggle";

type Props = {
  org: Organization;
  nameOf: (item: string) => string;
  item: string;
  value: Defaults;
  onChange: (value: Defaults) => void;
  onEdit: (preset: Preset) => void;
};

const fields = [
  ["provider", "Provider", "e.g. codex"],
  ["model", "Model", "Model ID"],
  ["reasoning", "Reasoning", "e.g. high"],
] as const;

export function AgentDefaults({ org, item, nameOf, value, onChange, onEdit }: Props) {
  const { colors } = useUI();
  const update = (patch: Defaults) => onChange({ ...value, ...patch });
  return (
    <>
      <Toggle
        label="Inherit from parent projects and folders"
        hint="Prompts combine in order. Local values override inherited settings."
        value={value.inherit !== false}
        onChange={(inherit) => update({ inherit })}
      />
      <View style={{ gap: 10 }}>
        <PresetPicker
          kind="profile"
          records={org.profiles}
          selected={value.profile}
          onSelect={(profile) => update({ profile })}
          onEdit={onEdit}
        />
        <PresetPicker
          kind="template"
          records={org.templates}
          selected={value.template}
          onSelect={(template) => update({ template })}
          onEdit={onEdit}
        />
      </View>
      <View style={{ gap: 14 }}>
        <Text style={{ color: colors.foreground, fontWeight: "600", fontSize: 15 }}>
          {item.startsWith("p:") ? "Project settings" : "Folder settings"}
        </Text>
        <AgentFields value={value} update={update} />
      </View>
      <Preview org={org} item={item} nameOf={nameOf} />
    </>
  );
}

function AgentFields({ value, update }: { value: Defaults; update: (patch: Defaults) => void }) {
  return (
    <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {fields.map(([key, label, placeholder]) => (
          <View key={key} style={{ flexBasis: 142, flexGrow: key === "model" ? 2 : 1 }}>
            <Field label={label} value={value[key] ?? ""} placeholder={placeholder} onChangeText={(text) => update({ [key]: text })} />
          </View>
        ))}
      </View>
      <Field
        label="System prompt"
        multiline
        value={value.prompt ?? ""}
        placeholder="Add instructions for agents…"
        onChangeText={(prompt) => update({ prompt })}
      />
    </>
  );
}

type PickerProps = {
  kind: Preset["kind"];
  records: Record<string, Profile>;
  selected: string | undefined;
  onSelect: (id: string | undefined) => void;
  onEdit: (preset: Preset) => void;
};

function PresetPicker({ kind, records, selected, onSelect, onEdit }: PickerProps) {
  const { colors } = useUI();
  const [open, setOpen] = useState(false);
  const current = selected ? records[selected] : undefined;
  const label = kind === "profile" ? "Profile" : "Template";
  const entries = Object.entries(records).sort(([, a], [, b]) => a.name.localeCompare(b.name));
  return (
    <View style={{ borderColor: colors.border, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 52 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label} · ${current?.name ?? "None"}`}
          accessibilityState={{ expanded: open }}
          style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46 }}
          onPress={() => (entries.length ? setOpen(!open) : onEdit({ kind, name: "" }))}
        >
          <Icon name={kind === "profile" ? "UserRound" : "FileText"} size={17} color={colors.foregroundMuted} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: current ? colors.foregroundMuted : colors.foreground, fontSize: current ? 12 : 14 }}>{label}</Text>
            {current && <Text style={{ color: colors.foreground, fontWeight: "500" }}>{current.name}</Text>}
          </View>
          {!!entries.length && <Icon name={open ? "ChevronUp" : "ChevronDown"} size={16} color={colors.foregroundMuted} />}
        </Pressable>
        {current && selected && <Tool label={`Edit ${kind}`} icon="Pencil" onPress={() => onEdit({ kind, id: selected, ...current })} />}
        <Hit label={`New ${kind}`} style={{ paddingHorizontal: 6, gap: 5, minHeight: 40 }} onPress={() => onEdit({ kind, name: "" })}>
          <Icon name="Plus" size={16} color={colors.foreground} />
          <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>New</Text>
        </Hit>
      </View>
      {open &&
        [["", { name: `No ${kind}` }] as const, ...entries].map(([id, record]) => (
          <Pressable
            key={id}
            accessibilityRole="radio"
            accessibilityState={{ checked: (selected ?? "") === id }}
            style={{ borderTopWidth: 1, borderTopColor: colors.border, minHeight: 42, flexDirection: "row", gap: 8, alignItems: "center" }}
            onPress={() => {
              onSelect(id || undefined);
              setOpen(false);
            }}
          >
            <Text style={{ flex: 1, color: colors.foreground }}>{record.name}</Text>
            {(selected ?? "") === id && <Icon name="Check" size={16} color={colors.foreground} />}
          </Pressable>
        ))}
    </View>
  );
}

export function PresetEditor({
  value,
  setValue,
  onCancel,
  onApply,
}: {
  value: Preset;
  setValue: (value: Preset) => void;
  onCancel: () => void;
  onApply: (value: Preset) => void;
}) {
  const { colors } = useUI();
  const profile = value.kind === "profile";
  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 6 }}>
        <Text style={{ color: colors.foreground, fontSize: 18, fontWeight: "600" }}>
          {value.id ? "Edit" : "New"} {value.kind}
        </Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 18 }}>
          {value.id
            ? `Saving changes updates every project and folder using this ${value.kind}.`
            : "Save your changes to reuse this on the same host."}
        </Text>
      </View>
      <Field label={profile ? "Profile name" : "Template name"} value={value.name} onChangeText={(name) => setValue({ ...value, name })} />
      {profile ? (
        <AgentFields value={value} update={(patch) => setValue({ ...value, ...patch })} />
      ) : (
        <Field
          label="System prompt"
          multiline
          value={value.prompt ?? ""}
          placeholder="Add reusable instructions…"
          onChangeText={(prompt) => setValue({ ...value, prompt })}
        />
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "flex-end" }}>
        <Button label="Cancel" variant="quiet" onPress={onCancel} />
        <Button
          label={`Use ${value.kind}`}
          variant="primary"
          onPress={() => onApply(value)}
          disabled={!value.name.trim() || (!profile && !value.prompt?.trim())}
        />
      </View>
    </View>
  );
}

function Preview({ org, item: current, nameOf }: Pick<Props, "org" | "item" | "nameOf">) {
  const { colors } = useUI();
  const resolved = resolveDefaults(org, current);
  const muted = { color: colors.foregroundMuted, fontSize: 13, lineHeight: 18 };
  const source = ({ item, profile, template }: DefaultsSource) => {
    const owner = item !== current ? nameOf(item) : item.startsWith("p:") ? "This project" : "This folder";
    if (profile) return `${owner} · Profile ${org.profiles[profile]?.name}`;
    if (template) return `${owner} · Template ${org.templates[template]?.name}`;
    return owner;
  };
  return (
    <View style={{ backgroundColor: colors.surface1, borderRadius: 12, padding: 16, gap: 12 }}>
      <Text style={{ color: colors.foreground, fontSize: 15, fontWeight: "600" }}>Effective defaults</Text>
      {fields.map(([key, label]) => {
        const origin = resolved.sources[key];
        return (
          <View key={key} style={{ flexDirection: "row", gap: 12 }}>
            <Text style={{ ...muted, width: 78 }}>{label}</Text>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: colors.foreground }}>{resolved[key] ?? "Paseo default"}</Text>
              {origin && <Text style={muted}>{source(origin)}</Text>}
            </View>
          </View>
        );
      })}
      {!!resolved.prompt && (
        <View style={{ gap: 6, borderTopColor: colors.border, borderTopWidth: 1, paddingTop: 12 }}>
          <Text style={muted}>System prompt · {resolved.sources.prompt.map(source).join(" → ")}</Text>
          <Text selectable style={{ color: colors.foreground, lineHeight: 20 }}>
            {resolved.prompt}
          </Text>
        </View>
      )}
      <Text style={muted}>
        A configured provider can replace the one selected at launch. For the same provider, explicit model and reasoning choices take
        priority. Prompt support varies by provider.
      </Text>
    </View>
  );
}
