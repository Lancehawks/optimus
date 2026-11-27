import { useEffect } from "react";
import { View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "@/auth/AuthProvider";
import { useTheme } from "@/lib/theme";
import { markPushRead, routeForPush } from "@/push/push";

// Show pushes as banners even while Optimus is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
});

// Opens the screen a tapped push points to, whether the tap launched the app
// or arrived while it was running.
function usePushTaps(signedIn: boolean) {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!signedIn || !response) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const data = response.notification.request.content.data as Record<string, unknown> | undefined;
    router.push(routeForPush(data) as never);
    markPushRead(data);
    Notifications.clearLastNotificationResponseAsync().catch(() => {});
  }, [response, signedIn]);
}

function RootNavigator() {
  const { status } = useAuth();
  const theme = useTheme();
  usePushTaps(status === "signedIn");

  if (status === "loading") return <View style={{ flex: 1, backgroundColor: theme.canvas }} />;

  // Detail screens get a native header with a back button.
  const detail = {
    headerShown: true,
    headerStyle: { backgroundColor: theme.canvas },
    headerTintColor: theme.heading,
    headerShadowVisible: false,
    headerTitleStyle: { fontSize: 16, fontWeight: "600" as const },
  };

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.canvas } }}>
      <Stack.Protected guard={status === "signedIn"}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="task/[id]" options={{ ...detail, title: "Task" }} />
        <Stack.Screen name="event/[id]" options={{ ...detail, title: "Event" }} />
        <Stack.Screen name="event/edit" options={{ ...detail, title: "Event", presentation: "modal" }} />
        <Stack.Screen name="note/[id]" options={{ ...detail, title: "Note" }} />
        <Stack.Screen name="notifications" options={{ ...detail, title: "Notifications" }} />
        <Stack.Screen name="review" options={{ ...detail, title: "Morning review", presentation: "modal" }} />
        <Stack.Screen name="mobile/oauth/google" options={{ presentation: "modal" }} />
      </Stack.Protected>
      <Stack.Protected guard={status === "signedOut"}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <StatusBar style="auto" />
          <RootNavigator />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
