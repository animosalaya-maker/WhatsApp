import React, { useEffect, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { api } from "../api";
import { colors, shared } from "../theme";
import { cleanUsername, isUsername } from "../types";
import { T } from "./ui";

/** A username box that says while typing whether the name is free. The server still has the last word. */
export function UsernameField({ value, onChange, current }: { value: string; onChange: (value: string) => void; current?: string | null }) {
  const [taken, setTaken] = useState<{ name: string; taken: boolean } | null>(null);
  const valid = isUsername(value);

  useEffect(() => {
    if (!valid || value === current) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api<{ available: boolean }>(`/auth/username-available?username=${encodeURIComponent(value)}`)
        .then(result => { if (!cancelled) setTaken({ name: value, taken: !result.available }); })
        .catch(() => undefined);
    }, 500);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [value, valid, current]);

  const known = taken?.name === value ? taken : null;
  const [hint, color] = !value ? ["بهذا الاسم يجدك أصدقاؤك، ولا يتكرر عند أحد.", colors.muted]
    : !valid ? ["غير متوفر. من 5 إلى 24: أحرف إنجليزية أو أرقام أو _", colors.danger]
    : value === current ? ["هذا معرّفك الحالي.", colors.muted]
    : !known ? ["…", colors.muted]
    : known.taken ? ["غير متوفر. اختر اسماً آخر.", colors.danger] : ["✓ الاسم متاح", colors.accent];

  return (
    <View style={{ gap: 4 }}>
      <View style={styles.box}>
        <TextInput accessibilityLabel="المعرّف الشخصي" value={value} onChangeText={text => onChange(cleanUsername(text))} maxLength={24} autoCapitalize="none" autoCorrect={false} spellCheck={false}
          autoComplete="username-new" placeholder="ahmad_99" placeholderTextColor={colors.muted} style={styles.input} />
        <T style={styles.at}>@</T>
      </View>
      <T accessibilityLiveRegion="polite" style={{ fontSize: 12, color }}>{hint}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { ...shared.input, flexDirection: "row", alignItems: "center", paddingVertical: 0 },
  // The row runs right to left, so the @ lands on the left, in front of the name.
  input: { ...shared.input, flex: 1, minHeight: 48, borderWidth: 0, backgroundColor: "transparent", paddingHorizontal: 4, textAlign: "left" },
  at: { color: colors.accent, fontSize: 17 },
});
