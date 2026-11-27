import { Alert, Linking, StyleSheet, Text, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { EVENT_STATUS_OPTIONS, getEventDisplayColor } from "@shared/eventDisplay.js";
import { useAuth } from "@/auth/AuthProvider";
import { Button, Card, Chip, ChipRow, ErrorState, ListItem, Loading, Muted, Row, Screen, SectionTitle } from "@/components/ui";
import { useEvent, useEventMutations } from "@/data/calendar";
import { addDateDays, dateKey, formatDayKey, formatTime, relativeDayLabel, todayKey, useTimeZone } from "@/lib/time";
import { radius, spacing, useTheme } from "@/lib/theme";
import type { CalendarEvent, EventStatus } from "@/lib/types";

const REPEAT_LABELS: Record<string, string> = { daily: "Every day", weekly: "Every week", monthly: "Every month", yearly: "Every year" };

function whenText(event: CalendarEvent, timeZone: string) {
  const today = todayKey(timeZone);
  if (event.all_day) {
    const start = event.start_date || event.start_time.slice(0, 10);
    const last = addDateDays(event.end_date || event.end_time.slice(0, 10), -1);
    return last > start ? `${formatDayKey(start)} – ${formatDayKey(last)} · All day` : `${relativeDayLabel(start, today)} · All day`;
  }
  const startDay = dateKey(event.start_time, timeZone);
  const endDay = dateKey(event.end_time, timeZone);
  const range = `${formatTime(event.start_time, timeZone)} – ${formatTime(event.end_time, timeZone)}`;
  return endDay === startDay
    ? `${relativeDayLabel(startDay, today)} · ${range}`
    : `${formatDayKey(startDay)} ${formatTime(event.start_time, timeZone)} – ${formatDayKey(endDay)} ${formatTime(event.end_time, timeZone)}`;
}

export default function EventScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const timeZone = useTimeZone();
  const { user } = useAuth();
  const event = useEvent(id);
  const { update, remove } = useEventMutations();

  if (event.isLoading) return <Screen edges={[]}><Loading /></Screen>;
  if (!event.data) return <Screen edges={[]}><ErrorState error={event.error} onRetry={event.refetch} /></Screen>;

  const data = event.data;
  const mine = !user || data.user_id === user.id;
  const canEdit = mine || Boolean(data.is_project_owner);
  const repeats = Boolean(data.recurrence_rule) || Boolean(data._isRecurrenceInstance);
  const status: EventStatus = data.status || "scheduled";

  const setStatus = (next: EventStatus) =>
    update.mutate({ id: data.id, changes: { status: next } }, { onError: (error) => Alert.alert("Couldn't update", error.message) });

  const confirmDelete = () =>
    Alert.alert(
      repeats ? "Delete every occurrence?" : "Delete event?",
      repeats ? `"${data.title}" repeats. Deleting it removes the whole series.` : `"${data.title}" will be deleted${data.google_event_id ? " here and in Google Calendar" : ""}.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () =>
            remove.mutate(data._masterEventId || data.id, {
              onSuccess: () => router.back(),
              onError: (error) => Alert.alert("Couldn't delete", error.message),
            }),
        },
      ]
    );

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: data.calendar_name || "Event" }} />
      <View style={styles.titleRow}>
        <View style={[styles.swatch, { backgroundColor: getEventDisplayColor(data) }]} />
        <View style={styles.titleText}>
          <Text style={[styles.title, { color: theme.heading }, data.status === "cancelled" && styles.struck]}>{data.title}</Text>
          <Text style={[styles.when, { color: theme.body }]}>{whenText(data, timeZone)}</Text>
          {repeats ? <Muted>{REPEAT_LABELS[data.recurrence_rule ?? ""] ?? "Repeats"}</Muted> : null}
        </View>
      </View>

      {canEdit ? (
        <>
          <SectionTitle>Status{repeats ? " of this occurrence" : ""}</SectionTitle>
          <ChipRow>
            {EVENT_STATUS_OPTIONS.map((option) => (
              <Chip key={option.value} label={option.label} selected={status === option.value} onPress={() => setStatus(option.value as EventStatus)} />
            ))}
          </ChipRow>
        </>
      ) : null}

      <Card>
        {data.location ? (
          <ListItem
            title={data.location}
            subtitle="Location"
            onPress={() => Linking.openURL(`geo:0,0?q=${encodeURIComponent(data.location!)}`).catch(() => {})}
          />
        ) : null}
        <Row title={data.project_name || "Personal"} description={data.project_name ? "Shared with the project" : "Only you can see it"} />
        <Row title={data.calendar_name || "Calendar"} description={data.google_event_id ? "Synced with Google Calendar" : "Calendar"} last />
      </Card>

      {data.description ? (
        <Card>
          <Text style={[styles.description, { color: theme.body }]}>{data.description}</Text>
        </Card>
      ) : null}

      {data.linked_tasks?.length ? (
        <>
          <SectionTitle>Tasks</SectionTitle>
          <Card>
            {data.linked_tasks.map((task, index) => (
              <ListItem
                key={task.id}
                title={task.title}
                subtitle={task.project_name ?? undefined}
                struck={task.status === "done"}
                last={index === data.linked_tasks.length - 1}
                onPress={() => router.push(`/task/${task.id}`)}
              />
            ))}
          </Card>
        </>
      ) : null}

      {canEdit ? (
        <View style={styles.actions}>
          <Button label="Edit" variant="secondary" onPress={() => router.push({ pathname: "/event/edit", params: { id: data._masterEventId || data.id } })} />
          <Button label="Delete" variant="danger" onPress={confirmDelete} loading={remove.isPending} />
        </View>
      ) : (
        <Muted>{"Only the person who created this event, or the project's owner, can change it."}</Muted>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: "row", gap: spacing.md, paddingTop: spacing.xs },
  swatch: { width: 6, borderRadius: radius.sm },
  titleText: { flex: 1, gap: 4 },
  title: { fontSize: 22, fontWeight: "600" },
  when: { fontSize: 15 },
  struck: { textDecorationLine: "line-through" },
  description: { padding: spacing.lg, fontSize: 15, lineHeight: 21 },
  actions: { gap: spacing.sm, marginTop: spacing.md },
});
