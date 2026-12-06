// VRDMotors design tokens (light + dark). Brand values from the product brief.
import { useMemo } from "react";
import { Appearance, StyleSheet, useColorScheme } from "react-native";

export type ColorScheme = "light" | "dark";

const light = {
  surface: "#F5F7F4",
  onSurface: "#0F1A10",
  surfaceSecondary: "#FFFFFF",
  onSurfaceSecondary: "#1F2A20",
  surfaceTertiary: "#EBEFE9",
  onSurfaceTertiary: "#4A574B",
  surfaceInverse: "#1B2A1C",
  onSurfaceInverse: "#FFFFFF",
  muted: "#5F6B60",
  brand: "#1B5E20",
  onBrand: "#FFFFFF",
  brandPrimary: "#1B5E20",
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#4CAF50",
  onBrandSecondary: "#FFFFFF",
  brandTertiary: "#E3F1E4",
  onBrandTertiary: "#1B5E20",
  success: "#2E7D32",
  onSuccess: "#FFFFFF",
  warning: "#F57C00",
  onWarning: "#FFFFFF",
  error: "#D32F2F",
  onError: "#FFFFFF",
  info: "#1976D2",
  onInfo: "#FFFFFF",
  offline: "#757575",
  onOffline: "#FFFFFF",
  border: "#DDE3DA",
  borderStrong: "#B8C2B5",
  divider: "#E6EBE4",
  shadow: "#000000",
};

export type ThemeColors = typeof light;

const dark: ThemeColors = {
  surface: "#0E140F",
  onSurface: "#E8EEE7",
  surfaceSecondary: "#172019",
  onSurfaceSecondary: "#D5DDD4",
  surfaceTertiary: "#223024",
  onSurfaceTertiary: "#AFC0AE",
  surfaceInverse: "#E8EEE7",
  onSurfaceInverse: "#0E140F",
  muted: "#93A392",
  brand: "#66BB6A",
  onBrand: "#06210A",
  brandPrimary: "#4CAF50",
  onBrandPrimary: "#06210A",
  brandSecondary: "#2E7D32",
  onBrandSecondary: "#FFFFFF",
  brandTertiary: "#1E3A21",
  onBrandTertiary: "#A5D6A7",
  success: "#66BB6A",
  onSuccess: "#06210A",
  warning: "#FFA726",
  onWarning: "#1A0E00",
  error: "#EF5350",
  onError: "#FFFFFF",
  info: "#42A5F5",
  onInfo: "#04172A",
  offline: "#9E9E9E",
  onOffline: "#111111",
  border: "#2A372B",
  borderStrong: "#3D4E3E",
  divider: "#243025",
  shadow: "#000000",
};

export const defaultScheme = "light" satisfies ColorScheme;
export const themes: { light: ThemeColors; dark?: ThemeColors } = { light, dark };

export function setColorScheme(scheme: ColorScheme | null) {
  Appearance.setColorScheme?.(scheme ?? "unspecified");
}

export function useTheme(): { scheme: ColorScheme; colors: ThemeColors } {
  const system = useColorScheme();
  const scheme: ColorScheme = (system === "light" || system === "dark") && themes[system] ? system : defaultScheme;
  return { scheme, colors: themes[scheme] ?? themes.light };
}

export function makeStyles<T extends StyleSheet.NamedStyles<T> | StyleSheet.NamedStyles<any>>(
  factory: (colors: ThemeColors) => T & StyleSheet.NamedStyles<any>,
): () => T {
  return function useStyles(): T {
    const { colors } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors)), [colors]);
  };
}

export const statusColor = (c: ThemeColors, s?: string) =>
  ({ working: c.brandSecondary, idle: c.warning, parked: c.warning, charging: c.info, critical: c.error }[s ?? ""] ?? c.offline);
