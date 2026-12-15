// Design tokens for this app (light theme). Keys match the "color" block of
// /app/design_guidelines.json, with a warm horeca tint and AA-contrast status colors.
// Build styles with makeStyles; read useTheme().colors for non-style color props.

import { useMemo } from "react";
import { Appearance, StyleSheet, useColorScheme } from "react-native";

export type ColorScheme = "light" | "dark";

const light = {
  surface: "#F7F5F1",
  onSurface: "#1C1C1A",
  surfaceSecondary: "#FFFFFF",
  onSurfaceSecondary: "#1C1C1A",
  surfaceTertiary: "#EFECE6",
  onSurfaceTertiary: "#3A3A36",
  surfaceInverse: "#1C1C1A",
  onSurfaceInverse: "#FFFFFF",
  muted: "#6B6B66",

  brand: "#2E4F3B",
  onBrand: "#FFFFFF",
  brandPrimary: "#2E4F3B",
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#4A7055",
  onBrandSecondary: "#FFFFFF",
  brandTertiary: "#E6EFE9",
  onBrandTertiary: "#2E4F3B",

  // Department accents: Keuken = forest green, Bediening = warm terracotta
  keuken: "#2E4F3B",
  onKeuken: "#FFFFFF",
  keukenTint: "#E6EFE9",
  onKeukenTint: "#2E4F3B",
  bediening: "#9A4A28",
  onBediening: "#FFFFFF",
  bedieningTint: "#F6E7DD",
  onBedieningTint: "#8A3F20",
  // Extra department accents (cycled by department.color index 2..5)
  dept2: "#2F5D7C",
  dept2Tint: "#E3EDF4",
  dept3: "#7A5A0E",
  dept3Tint: "#F5EDD8",
  dept4: "#6B3F6E",
  dept4Tint: "#F1E6F1",
  dept5: "#2F6B64",
  dept5Tint: "#E0F0EE",
  // Readability veil over a company background photo
  backgroundVeil: "rgba(247,245,241,0.88)",

  success: "#1F7A3F",
  onSuccess: "#FFFFFF",
  warning: "#A35A00",
  onWarning: "#FFFFFF",
  error: "#C0352B",
  onError: "#FFFFFF",
  info: "#5E5E63",
  onInfo: "#FFFFFF",

  border: "#E3DFD8",
  borderStrong: "#C7C2B8",
  divider: "#E9E5DE",
  scrim: "rgba(0,0,0,0.45)",
};

export type ThemeColors = typeof light;

export const defaultScheme = "light" satisfies ColorScheme;

export const themes: { light: ThemeColors; dark?: ThemeColors } = { light };

export function setColorScheme(scheme: ColorScheme | null) {
  Appearance.setColorScheme?.(scheme ?? "unspecified");
}

setColorScheme?.(themes.dark ? null : defaultScheme);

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

export const fonts = {
  regular: "PlusJakartaSans-Regular",
  medium: "PlusJakartaSans-Medium",
  semibold: "PlusJakartaSans-SemiBold",
  bold: "PlusJakartaSans-Bold",
  extrabold: "PlusJakartaSans-ExtraBold",
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 };
export const radius = { sm: 6, md: 12, lg: 20, pill: 999 };
