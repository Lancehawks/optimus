import Feather from "@expo/vector-icons/Feather";
import { Tabs } from "expo-router";
import type { ColorValue } from "react-native";
import { useTheme } from "@/lib/theme";

type IconName = keyof typeof Feather.glyphMap;

const tab = (title: string, icon: IconName) => ({
  title,
  tabBarIcon: ({ color, size }: { color: ColorValue; size: number }) => (
    <Feather name={icon} color={color as string} size={size - 2} />
  ),
});

export default function TabsLayout() {
  const theme = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.accent,
        tabBarInactiveTintColor: theme.muted,
        tabBarStyle: { backgroundColor: theme.surface, borderTopColor: theme.border },
        sceneStyle: { backgroundColor: theme.canvas },
      }}
    >
      <Tabs.Screen name="index" options={tab("Today", "sun")} />
      <Tabs.Screen name="tasks" options={tab("Tasks", "check-square")} />
      <Tabs.Screen name="calendar" options={tab("Calendar", "calendar")} />
      <Tabs.Screen name="notes" options={tab("Notes", "file-text")} />
      <Tabs.Screen name="more" options={tab("More", "menu")} />
    </Tabs>
  );
}
