import { DarkTheme, DefaultTheme, type Theme } from "expo-router";
import { colorScheme, useColorScheme } from "nativewind";
import { type ColorValue, DynamicColorIOS, Platform, StyleSheet } from "react-native";

export { innerRadius, radius } from "./radius";

// Spacing steps in pt; the same names as the Tailwind spacing tokens.
export const space = { inline: 4, stack: 8, item: 12, inset: 16, margin: 20, group: 32, pause: 48, hero: 96 } as const;

// One device pixel: the width of every separator line (`border-hairline`, `h-hairline` in classes).
export const hairline = StyleSheet.hairlineWidth;

// The app's idea: a dispatch board for the Serbian gas day, lit by the blue of a gas flame.
// Hex mirror of the RGB channels in global.css — change a token in both places.
export const palette = {
  light: {
    background: "#ffffff",
    foreground: "#0b1420",
    card: "#f3f5f8",
    cardForeground: "#0b1420",
    primary: "#0a5bd3",
    primaryForeground: "#ffffff",
    secondary: "#e9edf2",
    secondaryForeground: "#0b1420",
    muted: "#e9edf2",
    mutedForeground: "#55606e",
    destructive: "#c8001a",
    destructiveForeground: "#ffffff",
    border: "#e3e7ec",
    input: "#edf0f4",
  },
  dark: {
    background: "#070b10",
    foreground: "#f2f5f9",
    card: "#121821",
    cardForeground: "#f2f5f9",
    primary: "#5b9fff",
    primaryForeground: "#04101f",
    secondary: "#1b232e",
    secondaryForeground: "#f2f5f9",
    muted: "#1b232e",
    mutedForeground: "#98a3b1",
    destructive: "#ff5a4f",
    destructiveForeground: "#1a0502",
    border: "#252e3a",
    input: "#1b232e",
  },
} as const;

export type ColorScheme = keyof typeof palette;
export type ThemeColors = (typeof palette)[ColorScheme];

// NativeWind's store is what `dark:` utilities read, so hook colors and utilities cannot disagree.
export function useAppColorScheme(): ColorScheme {
  return useColorScheme().colorScheme === "dark" ? "dark" : "light";
}

export function useThemeColors(): ThemeColors {
  return palette[useAppColorScheme()];
}

/**
 * A color with a light and a dark value, for style props on every platform (`DynamicColorIOS` throws on Android).
 *
 * iOS swaps it natively when the appearance changes. Android and web return the value for the scheme at the time
 * of the call, so call it while rendering a component that re-renders on a scheme change (one using `useThemeColors`).
 */
export function dynamicColor(light: string, dark: string): ColorValue {
  if (Platform.OS === "ios") return DynamicColorIOS({ light, dark });
  return colorScheme.get() === "dark" ? dark : light;
}

function navigationTheme(scheme: ColorScheme, base: Theme): Theme {
  const colors = palette[scheme];
  return {
    ...base,
    colors: {
      primary: colors.primary,
      background: colors.background,
      card: colors.card,
      text: colors.foreground,
      border: colors.border,
      notification: colors.destructive,
    },
  };
}

export const navigationThemes: Record<ColorScheme, Theme> = {
  light: navigationTheme("light", DefaultTheme),
  dark: navigationTheme("dark", DarkTheme),
};
