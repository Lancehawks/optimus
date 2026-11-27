import { useMemo, useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { getEventDisplayColor, getEventStatusMeta } from "@shared/eventDisplay.js";
import { TimeGrid } from "@/components/calendar/TimeGrid";
import { Card, Chip, ChipRow, ErrorState, IconButton, ListItem, Loading, Muted, Screen } from "@/components/ui";
import { useEvents, useGoogleStatus } from "@/data/calendar";
import { api, ApiError } from "@/lib/api";
import { API_URL } from "@/lib/config";
import { pickDate } from "@/lib/pickers";
import { addDateDays, dateKey, formatDayKey, formatTime, rangeBounds, relativeDayLabel, todayKey, useTimeZone, weekStartKey } from "@/lib/time";
import { spacing, useTheme } from "@/lib/theme";
import type { CalendarEvent } from "@/lib/types";

type View_ = "agenda" | "day" | "week";
const AGENDA_DAYS = 14;

function eventDays(event: CalendarEvent, timeZone: string) {
  if (event.all_day) {
    const start = event.start_date || event.start_time.slice(0, 10);
    const end = event.end_date || event.end_time.slice(0, 10);
    return { start, end };
  }
  return { start: dateKey(event.start_time, timeZone), end: addDateDays(dateKey(new Date(Date.parse(event.end_time) - 1), timeZone), 1) };
}

function openEvent(event: CalendarEvent) {
  router.push(`/event/${encodeURIComponent(event.id)}`);
}

function Agenda({
  start,
  events,
  timeZone,
  refreshing,
  onRefresh,
  onOpenDay,
}: {
  start: string;
  events: CalendarEvent[];
  timeZone: string;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenDay: (day: string) => void;
}) {
  const theme = useTheme();
  const today = todayKey(timeZone);
  const days = useMemo(() => {
    const list: { day: string; events: CalendarEvent[] }[] = [];
    for (let index = 0; index < AGENDA_DAYS; index += 1) {
      const day = addDateDays(start, index);
      const dayEvents = events.filter((event) => {
        const span = eventDays(event, timeZone);
        return span.start <= day && span.end > day;
      });
      if (dayEvents.length || day === today) list.push({ day, events: dayEvents });
    }
    return list;
  }, [events, start, timeZone, today]);

  return (
    <ScrollView
      contentContainerStyle={styles.agenda}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[theme.accent]} tintColor={theme.accent} />}
    >
      {days.map(({ day, events: dayEvents }) => (
        <View key={day} style={styles.agendaDay}>
          <Pressable onPress={() => onOpenDay(day)}>
            <Text style={[styles.agendaLabel, { color: day === today ? theme.accent : theme.body }]}>
              {relativeDayLabel(day, today)}
              {day === today || day === addDateDays(today, 1) ? `  ·  ${formatDayKey(day)}` : ""}
            </Text>
          </Pressable>
          <Card>
            {dayEvents.length === 0 ? (
              <ListItem title="Nothing scheduled" last />
            ) : (
              dayEvents.map((event, index) => {
                const status = getEventStatusMeta(event);
                return (
                  <ListItem
                    key={event.id}
                    title={event.title}
                    subtitle={[event.location, event.calendar_name, status.label !== "Scheduled" ? status.label : null].filter(Boolean).join(" · ")}
                    struck={event.status === "cancelled"}
                    last={index === dayEvents.length - 1}
                    onPress={() => openEvent(event)}
                    left={
                      <View style={styles.agendaWhen}>
                        <Text style={[styles.agendaTime, { color: theme.heading }]}>{event.all_day ? "All day" : formatTime(event.start_time, timeZone)}</Text>
                        {!event.all_day ? <Text style={[styles.agendaEnd, { color: theme.muted }]}>{formatTime(event.end_time, timeZone)}</Text> : null}
                      </View>
                    }
                    right={<View style={[styles.dot, { backgroundColor: getEventDisplayColor(event) }]} />}
                  />
                );
              })
            )}
          </Card>
        </View>
      ))}
      <Muted>Showing two weeks from {formatDayKey(start)}.</Muted>
    </ScrollView>
  );
}

function GoogleBar() {
  const status = useGoogleStatus();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  const connect = async () => {
    setBusy(true);
    try {
      const { url } = await api<{ url: string }>("/google/auth");
      await WebBrowser.openAuthSessionAsync(url, `${API_URL}/mobile/oauth/google`);
      await status.refetch();
    } catch (error) {
      const message = error instanceof ApiError && error.status === 503
        ? "Google sign-in from the app isn't set up on the server yet. Connect Google Calendar on the web, under Calendar; it then syncs here too."
        : error instanceof Error ? error.message : String(error);
      Alert.alert("Couldn't connect", message);
    } finally {
      setBusy(false);
    }
  };

  const sync = async () => {
    setBusy(true);
    try {
      await api("/google/sync", { method: "POST" });
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["events"] }), status.refetch()]);
    } catch (error) {
      Alert.alert("Sync failed", error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  if (!status.data) return null;
  return status.data.connected ? (
    <Chip icon={busy ? "loader" : "refresh-cw"} label={busy ? "Syncing…" : "Sync Google"} onPress={busy ? undefined : sync} />
  ) : (
    <Chip icon="link" label={busy ? "Connecting…" : "Connect Google"} onPress={busy ? undefined : connect} />
  );
}

export default function Calendar() {
  const theme = useTheme();
  const timeZone = useTimeZone();
  const today = todayKey(timeZone);
  const params = useLocalSearchParams<{ date?: string; view?: View_ }>();
  const linkedDate = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : null;
  const linkedView: View_ = params.view === "week" || params.view === "agenda" ? params.view : "day";
  const [view, setView] = useState<View_>(linkedDate ? linkedView : "agenda");
  const [anchor, setAnchor] = useState(linkedDate ?? today);

  // Push taps and Today's day headings open a date here, also when the tab
  // is already open.
  const [seenLink, setSeenLink] = useState(linkedDate);
  if (linkedDate !== seenLink) {
    setSeenLink(linkedDate);
    if (linkedDate) {
      setAnchor(linkedDate);
      setView(linkedView);
    }
  }

  const range = useMemo(() => {
    if (view === "week") return { start: weekStartKey(anchor), days: 7 };
    if (view === "day") return { start: anchor, days: 1 };
    return { start: anchor, days: AGENDA_DAYS };
  }, [view, anchor]);
  const bounds = useMemo(() => rangeBounds(range.start, range.days, timeZone), [range, timeZone]);
  const days = useMemo(() => Array.from({ length: range.days }, (_, index) => addDateDays(range.start, index)), [range]);
  const events = useEvents(bounds.start, bounds.end);

  const step = view === "week" ? 7 : view === "day" ? 1 : AGENDA_DAYS;
  const move = (direction: number) => setAnchor((current) => addDateDays(current, direction * step));
  const title = view === "week"
    ? `${formatDayKey(days[0], { month: "short", day: "numeric" })} – ${formatDayKey(days[6], { month: "short", day: "numeric" })}`
    : view === "day"
      ? relativeDayLabel(anchor, today)
      : formatDayKey(anchor, { month: "long", year: "numeric" });

  const newEvent = (day = view === "agenda" ? today : anchor, minutes?: number) =>
    router.push({ pathname: "/event/edit", params: { date: day, ...(minutes !== undefined ? { minutes: String(minutes) } : {}) } });

  return (
    <Screen
      title={title}
      subtitle={view === "day" ? formatDayKey(anchor, { weekday: "long", month: "long", day: "numeric" }) : undefined}
      scroll={false}
      actions={
        <>
          <IconButton icon="chevron-left" label="Earlier" onPress={() => move(-1)} />
          <IconButton icon="chevron-right" label="Later" onPress={() => move(1)} />
          <IconButton icon="plus" label="New event" color={theme.accent} onPress={() => newEvent()} />
        </>
      }
    >
      <ChipRow>
        <Chip label="Agenda" selected={view === "agenda"} onPress={() => setView("agenda")} />
        <Chip label="Day" selected={view === "day"} onPress={() => setView("day")} />
        <Chip label="Week" selected={view === "week"} onPress={() => setView("week")} />
        <Chip icon="sun" label="Today" selected={anchor === today} onPress={() => setAnchor(today)} />
        <Chip
          icon="calendar"
          label="Go to date"
          onPress={async () => {
            const picked = await pickDate(anchor);
            if (picked) setAnchor(picked);
          }}
        />
        <GoogleBar />
      </ChipRow>

      {view === "day" ? (
        <ChipRow>
          {Array.from({ length: 7 }, (_, index) => addDateDays(weekStartKey(anchor), index)).map((day) => (
            <Chip
              key={day}
              label={`${formatDayKey(day, { weekday: "short" })} ${Number(day.slice(8))}`}
              selected={day === anchor}
              onPress={() => setAnchor(day)}
            />
          ))}
        </ChipRow>
      ) : null}

      <View style={styles.body}>
        {events.isLoading ? (
          <Loading />
        ) : events.error && !events.data ? (
          <ErrorState error={events.error} onRetry={events.refetch} />
        ) : view === "agenda" ? (
          <Agenda
            start={anchor}
            events={events.data ?? []}
            timeZone={timeZone}
            refreshing={events.isRefetching}
            onRefresh={events.refetch}
            onOpenDay={(day) => {
              setAnchor(day);
              setView("day");
            }}
          />
        ) : (
          <TimeGrid days={days} events={events.data ?? []} timeZone={timeZone} onPressEvent={openEvent} onPressSlot={(day, minutes) => newEvent(day, minutes)} />
        )}
        {events.isFetching && !events.isLoading ? (
          <View style={styles.fetching}>
            <Feather name="loader" size={14} color={theme.muted} />
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, marginHorizontal: -spacing.lg, paddingHorizontal: spacing.sm },
  agenda: { paddingHorizontal: spacing.sm, paddingBottom: spacing.xxl, gap: spacing.lg },
  agendaDay: { gap: spacing.sm },
  agendaLabel: { fontSize: 14, fontWeight: "600" },
  agendaWhen: { width: 64 },
  agendaTime: { fontSize: 13, fontWeight: "500" },
  agendaEnd: { fontSize: 11 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  fetching: { position: "absolute", top: 4, right: spacing.lg },
});
