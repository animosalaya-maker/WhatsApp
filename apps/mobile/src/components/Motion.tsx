import React, { ReactNode, useEffect, useRef } from "react";
import { Animated, Easing, I18nManager, StyleProp, StyleSheet, View, ViewStyle } from "react-native";
import { colors } from "../theme";

/** A screen that slides over the one below, from the side a right-to-left reader expects. */
export function Slide({ children, up }: { children: ReactNode; up?: boolean }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(progress, { toValue: 1, duration: 210, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [progress]);
  const from = up ? 60 : I18nManager.isRTL ? -70 : 70;
  const move = progress.interpolate({ inputRange: [0, 1], outputRange: [from, 0] });
  return <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, opacity: progress, transform: [up ? { translateY: move } : { translateX: move }] }]}>{children}</Animated.View>;
}

/** Grey rows in the shape of a list, shown while it loads. */
export function Skeleton({ rows = 8, style }: { rows?: number; style?: StyleProp<ViewStyle> }) {
  const pulse = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([0.9, 0.45].map(toValue => Animated.timing(pulse, { toValue, duration: 650, useNativeDriver: true }))));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <Animated.View accessibilityLabel="جارٍ التحميل" style={[{ opacity: pulse }, style]}>
      {Array.from({ length: rows }, (_, index) => <View key={index} style={styles.row}><View style={styles.circle} /><View style={{ flex: 1, gap: 9 }}><View style={[styles.bar, { width: "45%" }]} /><View style={[styles.bar, { width: "75%" }]} /></View></View>)}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 11 },
  circle: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.raised },
  bar: { height: 11, borderRadius: 6, backgroundColor: colors.raised },
});
