import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { colors, fonts } from "../theme";

const BUBBLE = "M50 9 A41 41 0 1 1 30 86 L13 93 L18 76 A41 41 0 0 1 50 9 Z";

export function LogoMark({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id="ring" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#5ffcf0" /><Stop offset="0.5" stopColor="#14e0d2" /><Stop offset="1" stopColor="#0a9c9a" /></LinearGradient>
        <LinearGradient id="silver" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#ffffff" /><Stop offset="1" stopColor="#b9c6cc" /></LinearGradient>
      </Defs>
      {[16, 12, 9].map(width => <Path key={width} d={BUBBLE} fill="none" stroke="#14e0d2" strokeOpacity={0.1} strokeWidth={width} strokeLinejoin="round" />)}
      <Path d={BUBBLE} fill={colors.background} stroke="url(#ring)" strokeWidth={5} strokeLinejoin="round" />
      <Path d="M28 35 L39 65 L50 40 L61 65 L72 35" fill="none" stroke="url(#silver)" strokeWidth={9.5} strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}

export function LogoStack({ size = 120 }: { size?: number }) {
  return (
    <View style={styles.stack} accessible accessibilityLabel="وصل WASL">
      <LogoMark size={size} />
      <Text style={[styles.latin, { fontSize: size * 0.34, lineHeight: size * 0.46 }]}>WASL</Text>
      <Text style={[styles.arabic, { fontSize: size * 0.27, lineHeight: size * 0.46 }]}>وصل</Text>
    </View>
  );
}

/** The light ribbon at the bottom of the welcome screen. */
export function Wave({ width }: { width: number }) {
  return (
    <Svg width={width} height={width * 0.42} viewBox="0 0 400 168" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id="wave" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#14e8d9" stopOpacity="0.1" /><Stop offset="0.5" stopColor="#5ffcf0" stopOpacity="0.95" /><Stop offset="1" stopColor="#14e8d9" stopOpacity="0.2" /></LinearGradient>
        <LinearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#14e8d9" stopOpacity="0.28" /><Stop offset="1" stopColor="#14e8d9" stopOpacity="0" /></LinearGradient>
      </Defs>
      <Path d="M0 30 C120 150 250 120 400 40 L400 168 L0 168 Z" fill="url(#fill)" />
      <Path d="M0 30 C120 150 250 120 400 40" stroke="url(#wave)" strokeWidth={3} fill="none" />
      <Path d="M0 64 C140 140 270 110 400 12" stroke="url(#wave)" strokeWidth={1.4} fill="none" />
      <Path d="M0 10 C110 170 260 140 400 70" stroke="url(#wave)" strokeWidth={1} fill="none" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  stack: { alignItems: "center" },
  latin: { fontFamily: fonts.bold, color: colors.text, letterSpacing: 1 },
  arabic: { fontFamily: fonts.bold, color: colors.accent },
});
