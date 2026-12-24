import React, { ReactNode } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, fonts } from "../theme";
import { IconName, T } from "./ui";

/** One line of a settings page: icon, title, explanation and something at the end. */
export function Row({ icon, title, text, textColor, danger, onPress, children }: { icon?: IconName; title: string; text?: string; textColor?: string; danger?: boolean; onPress?: () => void; children?: ReactNode }) {
  return (
    <Pressable accessibilityRole={onPress ? "button" : undefined} disabled={!onPress} onPress={onPress} android_ripple={{ color: colors.raised }} style={styles.row}>
      {icon && <Ionicons name={icon} size={24} color={danger ? colors.danger : colors.muted} />}
      <View style={{ flex: 1 }}>
        <T style={{ fontFamily: fonts.medium, fontSize: 16, color: danger ? colors.danger : colors.text }}>{title}</T>
        {!!text && <T numberOfLines={2} style={{ color: textColor ?? colors.muted, fontSize: 13, lineHeight: 21 }}>{text}</T>}
      </View>
      {children}
    </Pressable>
  );
}
export function ToggleRow({ value, onChange, ...row }: { icon?: IconName; title: string; text?: string; value: boolean; onChange: (value: boolean) => void }) {
  return <Row {...row}><Switch accessibilityLabel={row.title} value={value} onValueChange={onChange} trackColor={{ true: colors.accentDark, false: colors.line }} thumbColor={value ? colors.accent : colors.muted} /></Row>;
}
export const Divider = () => <View style={{ height: 8, backgroundColor: colors.surface }} />;

const styles = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center", gap: 22, minHeight: 62, paddingHorizontal: 22, paddingVertical: 9 } });
