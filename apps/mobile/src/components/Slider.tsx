import React, { useRef, useState } from "react";
import { PanResponder, StyleSheet, View } from "react-native";
import { fromLeft } from "../physical";
import { colors } from "../theme";
import { T } from "./ui";

const KNOB = 22;

/** Always runs from left to right, as in video tools. onChange follows the finger; onDone is called once. */
export function Slider({ label, value, min, max, onChange, onDone, format }: {
  label?: string; value: number; min: number; max: number; onChange: (value: number) => void; onDone?: (value: number) => void; format?: (value: number) => string;
}) {
  const [width, setWidth] = useState(0);
  const latest = useRef({ width, value, min, max, onChange, onDone, from: 0 });
  Object.assign(latest.current, { width, value, min, max, onChange, onDone });
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: event => { const now = latest.current; now.from = event.nativeEvent.locationX - KNOB / 2; now.onChange(at(now.from)); },
    onPanResponderMove: (_, gesture) => latest.current.onChange(at(latest.current.from + gesture.dx)),
    onPanResponderRelease: (_, gesture) => latest.current.onDone?.(at(latest.current.from + gesture.dx)),
    onPanResponderTerminate: () => latest.current.onDone?.(latest.current.value),
  })).current;
  function at(x: number) {
    const { width: full, min: low, max: high } = latest.current;
    const share = Math.max(0, Math.min(1, x / Math.max(1, full - KNOB)));
    const result = low + share * (high - low);
    // A small snap makes it easy to return to "no change".
    return low < 0 && high > 0 && Math.abs(result) < (high - low) * 0.03 ? 0 : result;
  }
  const share = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
  return (
    <View style={styles.row}>
      {!!label && <T style={styles.label}>{label}</T>}
      <View accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: format?.(value) ?? String(Math.round(value * 100)) }} style={styles.track} onLayout={event => setWidth(event.nativeEvent.layout.width)} {...responder.panHandlers}>
        <View pointerEvents="none" style={styles.line} />
        <View pointerEvents="none" style={[styles.bar, fromLeft(KNOB / 2 - 4), { width: 4 + share * Math.max(0, width - KNOB), backgroundColor: colors.accent }]} />
        <View pointerEvents="none" style={[styles.knob, fromLeft(share * Math.max(0, width - KNOB))]} />
      </View>
      {format && <T style={styles.value}>{format(value)}</T>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 40 },
  label: { width: 84, fontSize: 13 },
  value: { width: 48, fontSize: 12, color: colors.muted, textAlign: "center" },
  track: { flex: 1, height: 40, justifyContent: "center" },
  line: { position: "absolute", left: KNOB / 2 - 4, right: KNOB / 2 - 4, height: 4, borderRadius: 2, backgroundColor: colors.line },
  bar: { position: "absolute", height: 4, borderRadius: 2 },
  knob: { position: "absolute", width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: colors.accent, borderWidth: 3, borderColor: colors.text },
});
