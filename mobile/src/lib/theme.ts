import { useColorScheme } from "react-native";

// Mirrors the web design system (docs/design-system.md): warm neutrals and a
// single ultramarine accent.
const light = {
  canvas: "#f4f3f0",
  surface: "#ffffff",
  border: "#e6e3de",
  heading: "#1a1917",
  body: "#393734",
  muted: "#79746c",
  borderStrong: "#c9c4bc",
  pressed: "#efede9",
  accent: "#3346d3",
  accentSoft: "#eceefc",
  onAccent: "#ffffff",
  danger: "#c2410c",
  warning: "#b45309",
  success: "#15803d",
};

const dark: typeof light = {
  canvas: "#0e0e0d",
  surface: "#171716",
  border: "#2d2c2a",
  heading: "#efeeeb",
  body: "#d3d0ca",
  muted: "#8c8880",
  borderStrong: "#45433f",
  pressed: "#201f1d",
  accent: "#5f70f3",
  accentSoft: "#1d2142",
  onAccent: "#ffffff",
  danger: "#fb923c",
  warning: "#fbbf24",
  success: "#22c55e",
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === "dark" ? dark : light;
}

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 6, md: 10, lg: 14 };
