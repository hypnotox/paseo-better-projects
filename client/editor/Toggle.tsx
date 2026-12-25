import { Switch, Text, View } from "react-native";
import { useUI } from "../ui";

type Props = {
  label: string;
  hint?: string;
  value: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
};

export function Toggle({ label, hint, value, disabled, onChange }: Props) {
  const { colors } = useUI();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 16, minHeight: 46 }}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ color: disabled ? colors.foregroundMuted : colors.foreground, fontWeight: "500", fontSize: 14 }}>{label}</Text>
        {hint && <Text style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 18 }}>{hint}</Text>}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        disabled={disabled ?? false}
        onValueChange={onChange}
        trackColor={{ true: colors.accent, false: colors.foregroundMuted }}
      />
    </View>
  );
}
