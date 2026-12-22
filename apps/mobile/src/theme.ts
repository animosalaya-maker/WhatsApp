import { StyleSheet } from "react-native";

export const colors = {
  background: "#030709",
  surface: "#0b1418",
  raised: "#101c21",
  line: "#16282e",
  accent: "#14e8d9",
  accentDark: "#0a5a56",
  onAccent: "#02201e",
  text: "#f4f8f9",
  muted: "#8a9aa1",
  danger: "#ff5d73",
  mine: "#0b5450",
  theirs: "#1b262c",
};

export const fonts = { regular: "Cairo_400Regular", medium: "Cairo_600SemiBold", bold: "Cairo_700Bold" };

export const shared = StyleSheet.create({
  // The app always runs right-to-left, and React Native mirrors "left" to "right" in Text.
  text: { fontFamily: fonts.regular, color: colors.text, textAlign: "left", fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center" },
  // TextInput is not mirrored, so it needs the physical side.
  input: {
    fontFamily: fonts.regular, color: colors.text, textAlign: "right", fontSize: 15, minHeight: 50, paddingHorizontal: 16, paddingVertical: 8,
    borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface,
  },
  card: { borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
});
