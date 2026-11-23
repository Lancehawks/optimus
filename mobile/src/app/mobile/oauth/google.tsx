import { router, useLocalSearchParams } from "expo-router";
import { Button, EmptyState, Screen } from "@/components/ui";

// Google Calendar sign-in ends on https://<server>/mobile/oauth/google, which
// Android opens here through the verified App Link. The server never puts
// tokens in this URL, only a status and a fixed reason.
const REASONS: Record<string, string> = {
  access_denied: "Google access was declined.",
  invalid_state: "The sign-in link expired. Try connecting again.",
};

export default function GoogleOAuthResult() {
  const { status, reason } = useLocalSearchParams<{ status?: string; reason?: string }>();
  const connected = status === "connected";
  return (
    <Screen>
      <EmptyState
        title={connected ? "Google Calendar connected" : "Couldn't connect Google Calendar"}
        message={connected ? "Your events will sync to Optimus." : REASONS[reason ?? ""] ?? "Something went wrong. Try again."}
      />
      <Button label="Open calendar" onPress={() => router.replace("/calendar")} />
    </Screen>
  );
}
