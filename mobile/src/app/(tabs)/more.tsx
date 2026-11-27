import { useCallback, useEffect, useState } from "react";
import { Alert, Linking, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useAuth } from "@/auth/AuthProvider";
import { Button, Card, Row, Screen, SectionTitle } from "@/components/ui";
import { api, displayName } from "@/lib/api";
import { API_URL } from "@/lib/config";
import { radius, spacing, useTheme } from "@/lib/theme";
import { getPushState, registerForPush, sendTestPush, type PushState } from "@/push/push";

type Preferences = {
  eventReminders: boolean;
  reminderLeadMinutes: number;
  dailyAgenda: boolean;
  dailyAgendaTime: string;
  collaborationPush: boolean;
  showPreviews: boolean;
  soundEnabled: boolean;
};

const PREFERENCES_KEY = ["notification-preferences"];
const LEAD_OPTIONS = [0, 5, 10, 15, 30, 60];

function PushRow() {
  const theme = useTheme();
  const [state, setState] = useState<PushState | "loading" | "error">("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getPushState().then(setState).catch(() => setState("error"));
  }, []);

  const enable = async () => {
    setBusy(true);
    try {
      const next = await registerForPush({ prompt: true });
      setState(next);
      if (next === "denied") {
        Alert.alert("Notifications are off", "Allow notifications for Optimus in Android settings.", [
          { text: "Not now", style: "cancel" },
          { text: "Open settings", onPress: () => Linking.openSettings() },
        ]);
      }
    } catch (error) {
      Alert.alert("Couldn't turn on notifications", error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      const { devices } = await sendTestPush();
      const sent = devices.filter((device) => device.status === "sent" || device.status === "delivered").length;
      Alert.alert("Test sent", `Sent to ${sent} of ${devices.length} device${devices.length === 1 ? "" : "s"}.`);
    } catch (error) {
      Alert.alert("Test failed", error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const description = {
    loading: "Checking…",
    error: "Couldn't reach Optimus.",
    unavailable: "Push needs a real device.",
    denied: "Blocked in Android settings.",
    off: "Get reminders even when Optimus is closed.",
    on: "Reminders and updates arrive on this phone.",
  }[state];

  return (
    <Row title="Push on this phone" description={description}>
      {state === "on" ? (
        <Button label="Send test" variant="secondary" onPress={test} loading={busy} />
      ) : state === "off" || state === "denied" ? (
        <Button label={state === "denied" ? "Settings" : "Turn on"} onPress={state === "denied" ? () => Linking.openSettings() : enable} loading={busy} />
      ) : (
        <Text style={{ color: theme.muted }}>—</Text>
      )}
    </Row>
  );
}

function LeadPicker({ value, onChange, disabled }: { value: number; onChange: (minutes: number) => void; disabled: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.chips}>
      {LEAD_OPTIONS.map((minutes) => {
        const selected = minutes === value;
        return (
          <Pressable
            key={minutes}
            disabled={disabled}
            onPress={() => onChange(minutes)}
            style={[styles.chip, { borderColor: selected ? theme.accent : theme.border, backgroundColor: selected ? theme.accent : theme.surface }]}
          >
            <Text style={{ color: selected ? theme.onAccent : theme.body, fontSize: 13 }}>
              {minutes === 0 ? "At start" : `${minutes} min`}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function NotificationPreferences() {
  const queryClient = useQueryClient();
  const theme = useTheme();
  const { data: preferences } = useQuery({
    queryKey: PREFERENCES_KEY,
    queryFn: async () => (await api<{ preferences: Preferences }>("/notifications/preferences")).preferences,
  });
  const [saving, setSaving] = useState(false);

  const update = useCallback(async (change: Partial<Preferences>) => {
    const previous = queryClient.getQueryData<Preferences>(PREFERENCES_KEY);
    queryClient.setQueryData(PREFERENCES_KEY, { ...previous, ...change });
    setSaving(true);
    try {
      // The server merges partial updates.
      const { preferences: saved } = await api<{ preferences: Preferences }>("/notifications/preferences", {
        method: "PUT",
        body: { preferences: change },
      });
      queryClient.setQueryData(PREFERENCES_KEY, saved);
    } catch (error) {
      queryClient.setQueryData(PREFERENCES_KEY, previous);
      Alert.alert("Couldn't save", error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }, [queryClient]);

  if (!preferences) return <Row title="Loading…" last />;

  const toggle = (key: keyof Preferences) => (
    <Switch
      value={Boolean(preferences[key])}
      onValueChange={(value) => update({ [key]: value })}
      disabled={saving}
      trackColor={{ true: theme.accent }}
    />
  );

  return (
    <>
      <Row title="Event reminders" description="Before meetings, focus blocks and scheduled tasks.">
        {toggle("eventReminders")}
      </Row>
      {preferences.eventReminders ? (
        <View style={[styles.inset, { borderBottomColor: theme.border }]}>
          <LeadPicker value={preferences.reminderLeadMinutes} onChange={(minutes) => update({ reminderLeadMinutes: minutes })} disabled={saving} />
        </View>
      ) : null}
      <Row title="Morning agenda" description={`Your day at ${preferences.dailyAgendaTime}. Change the time on the web.`}>
        {toggle("dailyAgenda")}
      </Row>
      <Row title="Project invitations">{toggle("collaborationPush")}</Row>
      <Row title="Details on the lock screen" description="When off, pushes only say something arrived.">
        {toggle("showPreviews")}
      </Row>
      <Row title="Sound" last>{toggle("soundEnabled")}</Row>
    </>
  );
}

export default function More() {
  const { user, signOut } = useAuth();
  const theme = useTheme();
  const [signingOut, setSigningOut] = useState(false);

  return (
    <Screen title="More">
      <Card>
        <Row title={displayName(user) || "Signed in"} description={user?.email} last />
      </Card>

      <SectionTitle>Notifications</SectionTitle>
      <Card>
        <PushRow />
        <NotificationPreferences />
      </Card>

      <SectionTitle>Account</SectionTitle>
      <Button
        label="Sign out"
        variant="secondary"
        loading={signingOut}
        onPress={async () => {
          setSigningOut(true);
          try {
            await signOut();
          } finally {
            setSigningOut(false);
          }
        }}
      />
      <Button
        label="Delete account"
        variant="danger"
        onPress={() => WebBrowser.openBrowserAsync(`${API_URL}/account-deletion`)}
      />
      <Text style={[styles.footnote, { color: theme.muted }]}>
        Projects, the assistant, the library and other settings are on the web for now.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  inset: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: { borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 6 },
  footnote: { fontSize: 12, textAlign: "center", marginTop: spacing.md },
});
