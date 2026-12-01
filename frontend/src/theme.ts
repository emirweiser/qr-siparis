// Design tokens for this app (from /app/design_guidelines.json). Light theme only.
import { useMemo } from "react";
import { Appearance, StyleSheet, useColorScheme } from "react-native";

export type ColorScheme = "light" | "dark";

const light = {
  surface: "#FFFFFF",
  onSurface: "#1C1917",
  surfaceSecondary: "#F5F5F4",
  onSurfaceSecondary: "#44403C",
  surfaceTertiary: "#E7E5E4",
  onSurfaceTertiary: "#292524",
  surfaceInverse: "#1C1917",
  onSurfaceInverse: "#FFFFFF",
  muted: "#78716C",

  brand: "#3F6212",
  onBrand: "#FFFFFF",
  brandPrimary: "#3F6212",
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#4D7C0F",
  onBrandSecondary: "#FFFFFF",
  brandTertiary: "#ECFCCB",
  onBrandTertiary: "#3F6212",

  success: "#15803D",
  onSuccess: "#FFFFFF",
  warning: "#EAB308",
  onWarning: "#FFFFFF",
  error: "#DC2626",
  onError: "#FFFFFF",
  info: "#0F766E",
  onInfo: "#FFFFFF",

  border: "#E7E5E4",
  borderStrong: "#D6D3D1",
  divider: "#F5F5F4",
  overlay: "rgba(28,25,23,0.45)",
};

export type ThemeColors = typeof light;

export const defaultScheme = "light" satisfies ColorScheme;

export const themes: { light: ThemeColors; dark?: ThemeColors } = { light };

export const colors = light;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 };
export const radius = { sm: 6, md: 12, lg: 20, pill: 999 };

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
