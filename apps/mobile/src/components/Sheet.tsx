import React, { ReactNode, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, fonts } from "../theme";
import { IconName, T } from "./ui";

export type Action = { icon?: IconName; title: string; danger?: boolean; selected?: boolean; onPress: () => void };

/** A menu from the bottom. Android's own alert holds only three choices. */
export function Sheet({ title, text, actions, onClose, children }: { title?: string; text?: string; actions?: Action[]; onClose: () => void; children?: ReactNode }) {
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel="إغلاق" style={styles.scrim} onPress={onClose} />
      <View style={styles.sheet}>
        <View style={styles.grip} />
        {!!title && <T numberOfLines={2} style={styles.title}>{title}</T>}
        {!!text && <T style={styles.text}>{text}</T>}
        <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }}>
          {actions?.map(action => (
            <Pressable key={action.title} accessibilityRole="button" android_ripple={{ color: colors.raised }} onPress={() => { onClose(); action.onPress(); }} style={styles.row}>
              {action.icon && <Ionicons name={action.icon} size={22} color={action.danger ? colors.danger : colors.accent} />}
              <T style={{ flex: 1, fontSize: 16, color: action.danger ? colors.danger : colors.text }}>{action.title}</T>
              {action.selected !== undefined && <Ionicons name={action.selected ? "radio-button-on" : "radio-button-off"} size={21} color={colors.accent} />}
            </Pressable>
          ))}
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

/** Opens one menu at a time from anywhere in a screen. */
export function useSheet() {
  const [menu, setMenu] = useState<{ title?: string; text?: string; actions: Action[] } | null>(null);
  return { open: setMenu, node: menu && <Sheet {...menu} onClose={() => setMenu(null)} /> };
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)" },
  sheet: { maxHeight: "80%", paddingBottom: 22, backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  grip: { alignSelf: "center", width: 38, height: 4, borderRadius: 2, marginVertical: 10, backgroundColor: colors.line },
  title: { fontFamily: fonts.bold, fontSize: 18, paddingHorizontal: 20, paddingBottom: 4 },
  text: { color: colors.muted, fontSize: 13, paddingHorizontal: 20, paddingBottom: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 16, minHeight: 54, paddingHorizontal: 20 },
});
