import React, { ReactNode } from "react";
import { ActivityIndicator, Image, Pressable, StyleProp, StyleSheet, Text, TextProps, View, ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { API_URL } from "../config";
import { colors, fonts, shared } from "../theme";

export type IconName = React.ComponentProps<typeof Ionicons>["name"];

export function T({ style, ...props }: TextProps) {
  return <Text {...props} style={[shared.text, style]} />;
}

export function IconButton({ name, label, onPress, color = colors.text, size = 23, style, disabled }: {
  name: IconName; label: string; onPress: () => void; color?: string; size?: number; style?: StyleProp<ViewStyle>; disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled} hitSlop={4}
      style={({ pressed }) => [styles.icon, style, (pressed || disabled) && { opacity: 0.5 }]}>
      <Ionicons name={name} size={size} color={color} />
    </Pressable>
  );
}

export function Button({ title, onPress, busy, disabled, outline, danger, icon }: {
  title: string; onPress: () => void; busy?: boolean; disabled?: boolean; outline?: boolean; danger?: boolean; icon?: IconName;
}) {
  const color = danger ? colors.danger : outline ? colors.text : colors.onAccent;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={busy || disabled}
      style={({ pressed }) => [styles.button, outline && styles.outline, (pressed || disabled) && { opacity: 0.55 }]}>
      {busy ? <ActivityIndicator color={color} /> : <>
        {icon && <Ionicons name={icon} size={19} color={color} />}
        <Text style={[styles.buttonText, { color }]}>{title}</Text>
      </>}
    </Pressable>
  );
}

export function Chip({ title, active, onPress }: { title: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipText, active && { color: colors.onAccent }]}>{title}</Text>
    </Pressable>
  );
}

export const mediaSource = (path: string, token: string) => ({ uri: API_URL + path, headers: { Authorization: `Bearer ${token}` } });

export function Avatar({ name, path, token, size = 50 }: { name: string; path?: string | null; token: string; size?: number }) {
  const shape = { width: size, height: size, borderRadius: size / 2 };
  if (path?.startsWith("/media/")) return <Image accessibilityIgnoresInvertColors source={mediaSource(path, token)} style={[shape, { backgroundColor: colors.raised }]} />;
  return (
    <View style={[styles.avatar, shape]}>
      <Text style={{ fontFamily: fonts.bold, color: colors.accent, fontSize: size * 0.4, lineHeight: size * 0.7 }}>{Array.from(name.trim())[0] || "و"}</Text>
    </View>
  );
}

/** The blue badge of a verified account. */
export const Verified = ({ size = 16 }: { size?: number }) => <Ionicons name="checkmark-circle" accessibilityLabel="حساب موثّق" size={size} color="#3aa0ff" />;

/** A name with its badge, on one line. */
export function Name({ children, verified, style, size }: { children: string; verified?: boolean; style?: TextProps["style"]; size?: number }) {
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 1 }}><T numberOfLines={1} style={[{ flexShrink: 1 }, style]}>{children}</T>{verified && <Verified size={size} />}</View>;
}

/** The round button above the tab bar. */
export function Fab({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.fab, pressed && { transform: [{ scale: 0.93 }] }]}><Ionicons name={icon} size={25} color={colors.onAccent} /></Pressable>;
}

export function Header({ title, onBack, children }: { title: string; onBack?: () => void; children?: ReactNode }) {
  return (
    <View style={styles.header}>
      {onBack && <IconButton name="chevron-forward" label="رجوع" onPress={onBack} />}
      <Text numberOfLines={1} accessibilityRole="header" style={styles.headerTitle}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  button: { minHeight: 50, borderRadius: 14, backgroundColor: colors.accent, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
  outline: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  buttonText: { fontFamily: fonts.bold, fontSize: 15 },
  chip: { height: 38, paddingHorizontal: 18, borderRadius: 12, justifyContent: "center", backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontFamily: fonts.medium, fontSize: 13, color: colors.text },
  avatar: { alignItems: "center", justifyContent: "center", backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.accentDark },
  header: { minHeight: 60, flexDirection: "row", alignItems: "center", paddingHorizontal: 10 },
  fab: { position: "absolute", bottom: 18, end: 18, width: 58, height: 58, borderRadius: 20, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center", elevation: 6 },
  headerTitle: { flex: 1, fontFamily: fonts.bold, fontSize: 21, color: colors.text, textAlign: "left", paddingHorizontal: 6 },
});
