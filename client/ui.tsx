import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { createContext, type ReactNode, useContext, useState } from "react";
import { Pressable, Text, View, type ViewStyle } from "react-native";

interface UI {
  colors: PluginTheme["colors"];
  compact: boolean;
  dense: boolean;
  showKeys: boolean;
}
export const UIContext = createContext<UI | null>(null);
export function useUI(): UI {
  const ui = useContext(UIContext);
  if (!ui) throw new Error("Missing Paseo theme");
  return ui;
}
export const row = { flexDirection: "row", alignItems: "center", gap: 8 } as const;
export const wrap = { ...row, flexWrap: "wrap" } as const;
export function Label({
  children,
  muted = false,
  color,
  size = 14,
  weight = "400",
  lines,
  flex = false,
}: {
  children: ReactNode;
  muted?: boolean;
  color?: string;
  size?: number;
  weight?: "400" | "500" | "600" | "700";
  lines?: number;
  flex?: boolean;
}) {
  const { colors: c } = useUI();
  return (
    <Text
      numberOfLines={lines}
      style={{
        color: color ?? (muted ? c.foregroundMuted : c.foreground),
        fontSize: size,
        fontWeight: weight,
        flexShrink: 1,
        ...(flex ? { flex: 1 } : {}),
      }}
    >
      {children}
    </Text>
  );
}

export function Hit({
  label,
  onPress,
  onLongPress,
  children,
  style,
  disabled = false,
  selected = false,
}: {
  label: string;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  children: ReactNode;
  style?: ViewStyle;
  disabled?: boolean;
  selected?: boolean;
}) {
  const { colors: c } = useUI();
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  return (
    <Pressable
      key={label}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        { ...row, borderRadius: 8, minHeight: 32 },
        style,
        (selected || (!disabled && (hover || focus))) && { backgroundColor: c.surface2 },
        { opacity: disabled ? 0.46 : pressed ? 0.65 : 1 },
      ]}
    >
      {children}
    </Pressable>
  );
}
export function Button({
  label,
  icon,
  onPress,
  variant = "outline",
  disabled = false,
}: {
  label: string;
  icon?: string;
  onPress: () => void;
  variant?: "primary" | "quiet" | "danger" | "outline";
  disabled?: boolean;
}) {
  const { colors: c, compact } = useUI();
  const primary = variant === "primary";
  const tone = primary ? c.accentForeground : variant === "danger" ? c.statusDanger : c.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      accessibilityState={{ disabled }}
      onPress={onPress}
      style={({ pressed }) => [
        {
          ...row,
          justifyContent: "center",
          paddingHorizontal: 12,
          minHeight: compact ? 40 : 35,
          borderRadius: 9,
          gap: 6,
          borderWidth: 1,
          borderColor: variant === "quiet" || primary ? "transparent" : c.border,
          backgroundColor: primary ? c.accent : variant === "quiet" ? "transparent" : c.surface1,
          opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
        },
      ]}
    >
      {!!icon && <Icon name={icon} color={tone} size={16} />}
      <Label color={tone} size={13} weight="600">
        {label}
      </Label>
    </Pressable>
  );
}
export function Tool({
  icon,
  label,
  onPress,
  active = false,
  disabled = false,
  tone,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
  tone?: string;
}) {
  const { colors: c, compact } = useUI();
  const size = compact ? 38 : 32;
  return (
    <Hit
      label={label}
      onPress={onPress}
      disabled={disabled}
      selected={active}
      style={{ width: size, height: size, justifyContent: "center" }}
    >
      <Icon name={icon} size={17} color={tone ?? (active ? c.foreground : c.foregroundMuted)} />
    </Hit>
  );
}
export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
}) {
  const { colors: c } = useUI();
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 7, flexGrow: 1, flexShrink: 1 }}>
      <Label weight="500" size={13}>
        {label}
      </Label>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        accessibilityLabel={label}
        placeholder={placeholder ?? ""}
        autoCorrect={false}
        autoCapitalize="none"
        multiline={multiline}
        placeholderTextColor={c.foregroundMuted}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        style={{
          borderRadius: 9,
          paddingHorizontal: 12,
          paddingVertical: 9,
          fontSize: 14,
          color: c.foreground,
          minHeight: multiline ? 104 : 40,
          textAlignVertical: multiline ? "top" : "center",
          backgroundColor: c.surface0,
          borderColor: focus ? c.accent : c.border,
          outlineWidth: 0,
          borderWidth: 1,
        }}
      />
    </View>
  );
}
export function Title({ children, small = false }: { children: ReactNode; small?: boolean }) {
  return (
    <Label weight="600" size={small ? 16 : 23} flex lines={2}>
      {children}
    </Label>
  );
}
export function Notice({ text, danger = false }: { text: string; danger?: boolean }) {
  const { colors: c } = useUI();
  return (
    <View style={{ ...row, padding: 12, borderRadius: 9, backgroundColor: c.surface1 }}>
      <Icon name={danger ? "CircleAlert" : "Info"} size={16} color={danger ? c.statusDanger : c.foregroundMuted} />
      <Label size={13} color={danger ? c.statusDanger : c.foreground}>
        {text}
      </Label>
    </View>
  );
}
