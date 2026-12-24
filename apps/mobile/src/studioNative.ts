import { requireNativeViewManager, requireOptionalNativeModule } from "expo-modules-core";
import React from "react";
import { StyleProp, ViewStyle } from "react-native";

type Native = {
  probe(uri: string): Promise<{ durationMs: number; width: number; height: number; hasVideo: boolean }>;
  frames(uri: string, timesMs: number[], maxSide: number, exact: boolean): Promise<string[]>;
  export(project: string): Promise<string>;
  cancelExport(): Promise<void>;
  addListener(event: "onExportProgress", listener: (event: { progress: number }) => void): { remove(): void };
};
type PreviewProps = {
  project: string; playing: boolean; seek?: number[] | null; style?: StyleProp<ViewStyle>;
  onTick?: (event: { nativeEvent: { positionMs: number } }) => void; onProblem?: (event: { nativeEvent: { code: string } }) => void;
};

export const studio = requireOptionalNativeModule<Native>("VideoStudio");
export const StudioPreview: React.ComponentType<PreviewProps> | null = studio ? requireNativeViewManager<PreviewProps>("VideoStudio") : null;
