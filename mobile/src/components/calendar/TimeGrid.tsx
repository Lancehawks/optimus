import { useEffect, useMemo, useRef, type ComponentRef } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { getEventDisplayColor } from "@shared/eventDisplay.js";
import { dayBounds, formatDayKey, minutesIntoDay, todayKey } from "@/lib/time";
import { spacing, useTheme } from "@/lib/theme";
import { useNow } from "@/lib/useNow";
import type { CalendarEvent } from "@/lib/types";

const HOUR_HEIGHT = 52;
const GUTTER = 44;
const MIN_HEIGHT = 20;

type Placed = { event: CalendarEvent; top: number; height: number; column: number; columns: number };

// Timed events of one day, side by side where they overlap.
function placeDay(events: CalendarEvent[], day: string, timeZone: string): Placed[] {
  const { start: dayStart, end: dayEnd } = dayBounds(day, timeZone);
  const items = events
    .filter((event) => !event.all_day && Date.parse(event.end_time) > dayStart.getTime() && Date.parse(event.start_time) < dayEnd.getTime())
    .map((event) => {
      const start = Math.max(Date.parse(event.start_time), dayStart.getTime());
      const end = Math.min(Date.parse(event.end_time), dayEnd.getTime());
      const startMinutes = start === dayStart.getTime() ? 0 : minutesIntoDay(start, timeZone);
      const endMinutes = end === dayEnd.getTime() ? 24 * 60 : minutesIntoDay(end, timeZone);
      return { event, startMinutes, endMinutes: Math.max(endMinutes, startMinutes + 15) };
    })
    .sort((a, b) => a.startMinutes - b.startMinutes || b.endMinutes - a.endMinutes);

  const placed: Placed[] = [];
  let cluster: (typeof items[number] & { column: number })[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const columns = Math.max(1, ...cluster.map((item) => item.column + 1));
    for (const item of cluster) {
      placed.push({
        event: item.event,
        top: (item.startMinutes / 60) * HOUR_HEIGHT,
        height: Math.max(MIN_HEIGHT, ((item.endMinutes - item.startMinutes) / 60) * HOUR_HEIGHT - 2),
        column: item.column,
        columns,
      });
    }
    cluster = [];
  };
  for (const item of items) {
    if (item.startMinutes >= clusterEnd) {
      flush();
      clusterEnd = -1;
    }
    const taken = new Set(cluster.filter((other) => other.endMinutes > item.startMinutes).map((other) => other.column));
    let column = 0;
    while (taken.has(column)) column += 1;
    cluster.push({ ...item, column });
    clusterEnd = Math.max(clusterEnd, item.endMinutes);
  }
  flush();
  return placed;
}

function hourLabel(hour: number) {
  if (hour === 0) return "";
  return `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;
}

export function TimeGrid({
  days,
  events,
  timeZone,
  onPressEvent,
  onPressSlot,
}: {
  days: string[];
  events: CalendarEvent[];
  timeZone: string;
  onPressEvent: (event: CalendarEvent) => void;
  onPressSlot: (day: string, minutes: number) => void;
}) {
  const theme = useTheme();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const today = todayKey(timeZone);
  const compact = days.length > 1;

  const placedByDay = useMemo(() => days.map((day) => placeDay(events, day, timeZone)), [days, events, timeZone]);
  const allDay = useMemo(
    () =>
      days.map((day) =>
        events.filter((event) => {
          if (!event.all_day) return false;
          const start = event.start_date || event.start_time.slice(0, 10);
          const end = event.end_date || event.end_time.slice(0, 10);
          return start <= day && end > day;
        })
      ),
    [days, events]
  );
  const hasAllDay = allDay.some((list) => list.length > 0);

  // Open at 7 AM, or an hour before now on today, whenever the days change.
  const daysKey = days.join(",");
  useEffect(() => {
    const showsToday = daysKey.split(",").includes(today);
    const minutes = showsToday ? Math.max(0, minutesIntoDay(Date.now(), timeZone) - 60) : 7 * 60;
    const timer = setTimeout(() => scroll.current?.scrollTo({ y: (minutes / 60) * HOUR_HEIGHT, animated: false }), 0);
    return () => clearTimeout(timer);
  }, [daysKey, today, timeZone]);

  const now = useNow();
  const nowTop = (minutesIntoDay(now, timeZone) / 60) * HOUR_HEIGHT;

  return (
    <View style={styles.root}>
      {compact ? (
        <View style={[styles.dayHeader, { borderBottomColor: theme.border }]}>
          <View style={{ width: GUTTER }} />
          {days.map((day) => (
            <View key={day} style={styles.dayHeaderCell}>
              <Text style={[styles.dayHeaderWeekday, { color: theme.muted }]}>{formatDayKey(day, { weekday: "narrow" })}</Text>
              <Text style={[styles.dayHeaderDate, { color: day === today ? theme.accent : theme.heading }, day === today && styles.bold]}>
                {Number(day.slice(8))}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {hasAllDay ? (
        <View style={[styles.allDayRow, { borderBottomColor: theme.border }]}>
          <Text style={[styles.gutterText, { width: GUTTER, color: theme.muted }]}>all day</Text>
          {allDay.map((list, index) => (
            <View key={days[index]} style={styles.allDayCell}>
              {list.map((event) => (
                <Pressable key={event.id} onPress={() => onPressEvent(event)} style={[styles.allDayEvent, { backgroundColor: getEventDisplayColor(event) }]}>
                  <Text style={styles.eventTitle} numberOfLines={1}>{event.title}</Text>
                </Pressable>
              ))}
            </View>
          ))}
        </View>
      ) : null}
      <ScrollView ref={scroll} style={styles.root} contentContainerStyle={{ height: 24 * HOUR_HEIGHT + spacing.lg }}>
        <View style={styles.grid}>
          <View style={{ width: GUTTER }}>
            {Array.from({ length: 24 }, (_, hour) => (
              <Text key={hour} style={[styles.hour, styles.gutterText, { top: hour * HOUR_HEIGHT - 7, color: theme.muted }]}>
                {hourLabel(hour)}
              </Text>
            ))}
          </View>
          {days.map((day, index) => (
            <View key={day} style={[styles.dayColumn, { borderLeftColor: theme.border }]}>
              {Array.from({ length: 24 }, (_, hour) => (
                <Pressable
                  key={hour}
                  accessibilityLabel={`New event at ${hourLabel(hour) || "midnight"}`}
                  onPress={() => onPressSlot(day, hour * 60)}
                  style={[styles.hourCell, { top: hour * HOUR_HEIGHT, borderTopColor: theme.border }]}
                />
              ))}
              {placedByDay[index].map(({ event, top, height, column, columns }) => {
                const color = getEventDisplayColor(event);
                const done = event.status === "done" || event.status === "cancelled";
                return (
                  <Pressable
                    key={event.id}
                    onPress={() => onPressEvent(event)}
                    style={[
                      styles.event,
                      {
                        top,
                        height,
                        left: `${(column / columns) * 100}%`,
                        width: `${100 / columns}%`,
                        backgroundColor: color,
                        opacity: done ? 0.6 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.eventTitle, event.status === "cancelled" && styles.struck]} numberOfLines={height > 36 ? 2 : 1}>
                      {event.title}
                    </Text>
                  </Pressable>
                );
              })}
              {day === today ? <View pointerEvents="none" style={[styles.now, { top: nowTop, backgroundColor: theme.danger }]} /> : null}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  grid: { flexDirection: "row", flex: 1 },
  dayHeader: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: spacing.xs },
  dayHeaderCell: { flex: 1, alignItems: "center" },
  dayHeaderWeekday: { fontSize: 11 },
  dayHeaderDate: { fontSize: 15 },
  bold: { fontWeight: "700" },
  allDayRow: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 4, alignItems: "flex-start" },
  allDayCell: { flex: 1, gap: 2, paddingHorizontal: 1 },
  allDayEvent: { borderRadius: 4, paddingHorizontal: 4, paddingVertical: 2 },
  gutterText: { fontSize: 10, textAlign: "right", paddingRight: 6 },
  hour: { position: "absolute", right: 0, width: GUTTER },
  dayColumn: { flex: 1, borderLeftWidth: StyleSheet.hairlineWidth },
  hourCell: { position: "absolute", left: 0, right: 0, height: HOUR_HEIGHT, borderTopWidth: StyleSheet.hairlineWidth },
  event: { position: "absolute", borderRadius: 4, paddingHorizontal: 4, paddingVertical: 2, borderWidth: 1, borderColor: "rgba(255,255,255,0.6)", overflow: "hidden" },
  eventTitle: { color: "#fff", fontSize: 11, fontWeight: "600" },
  struck: { textDecorationLine: "line-through" },
  now: { position: "absolute", left: 0, right: 0, height: 2 },
});
