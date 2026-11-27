import { useMemo, useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { wallDate, wallDateToInstant } from "@shared/calendarTime.js";
import {
  BLOCK_LENGTH_OPTIONS,
  defaultBlockMinutes,
  formatBlockWhen,
  getDefaultStart,
  getFreeSlots,
  taskBlockEvent,
} from "@shared/timeBlocking.js";
import { OptionSheet } from "@/components/OptionSheet";
import { Card, Chip, ChipRow, ListItem, Muted, SectionTitle } from "@/components/ui";
import { useEventMutations, useEvents, type EventInput } from "@/data/calendar";
import { pickDate, pickTime } from "@/lib/pickers";
import { addDateDays, dayBounds, formatTime, relativeDayLabel, todayKey, wallToInstant } from "@/lib/time";
import { spacing, useTheme } from "@/lib/theme";
import type { TaskDetail } from "@/lib/types";

function lengthLabel(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

// Sets calendar time aside for a task: the same focus block the web's
// scheduler creates, placed in a free gap of the chosen day or at a set time.
export function TaskSchedule({ task, timeZone }: { task: TaskDetail; timeZone: string }) {
  const theme = useTheme();
  const today = todayKey(timeZone);
  const [day, setDay] = useState(today);
  const [minutes, setMinutes] = useState<number>(() => defaultBlockMinutes(task) ?? 60);
  const [choosingLength, setChoosingLength] = useState(false);
  const bounds = useMemo(() => dayBounds(day, timeZone), [day, timeZone]);
  const events = useEvents(bounds.start, bounds.end);
  const { create } = useEventMutations();

  const wallDay = useMemo(() => {
    const [year, month, date] = day.split("-").map(Number);
    return new Date(year, month - 1, date);
  }, [day]);

  const slots = useMemo(
    () => (events.data ? getFreeSlots(wallDay, events.data, timeZone, { minMinutes: minutes, limit: 4 }) : []),
    [events.data, wallDay, timeZone, minutes]
  );

  const schedule = (start: Date) => {
    const end = new Date(start.getTime() + minutes * 60_000);
    create.mutate(taskBlockEvent(task, start, end) as EventInput & { title: string; start_time: string; end_time: string }, {
      onSuccess: () => Alert.alert("Scheduled", `${relativeDayLabel(day, today)} at ${formatTime(start, timeZone)} for ${lengthLabel(minutes)}.`),
      onError: (error) => Alert.alert("Couldn't schedule", error.message),
    });
  };

  const atTime = async () => {
    const defaultStart = getDefaultStart(wallDay, timeZone);
    const time = await pickTime(`${String(defaultStart.getHours()).padStart(2, "0")}:${String(defaultStart.getMinutes()).padStart(2, "0")}`);
    if (!time) return;
    try {
      schedule(wallToInstant(day, time, timeZone));
    } catch (error) {
      Alert.alert("That time doesn't exist", error instanceof Error ? error.message : String(error));
    }
  };

  const otherDay = async () => {
    const picked = await pickDate(day);
    if (picked) setDay(picked);
  };

  const now = wallDate(new Date(), timeZone);
  const upcoming = task.blocks ?? [];

  return (
    <>
      <SectionTitle>Time on the calendar</SectionTitle>
      {upcoming.length ? (
        <Card>
          {upcoming.map((block, index) => (
            <ListItem
              key={block.id}
              title={formatBlockWhen(block, timeZone)}
              subtitle={block.all_day ? "All day" : `${formatTime(block.start_time, timeZone)} – ${formatTime(block.end_time, timeZone)}`}
              last={index === upcoming.length - 1}
              onPress={() => router.push(`/event/${encodeURIComponent(block.id)}`)}
            />
          ))}
        </Card>
      ) : null}
      <Card>
        <View style={styles.body}>
          <ChipRow>
            <Chip label="Today" selected={day === today} onPress={() => setDay(today)} />
            <Chip label="Tomorrow" selected={day === addDateDays(today, 1)} onPress={() => setDay(addDateDays(today, 1))} />
            <Chip
              icon="calendar"
              label={day !== today && day !== addDateDays(today, 1) ? relativeDayLabel(day, today) : "Other day"}
              selected={day !== today && day !== addDateDays(today, 1)}
              onPress={otherDay}
            />
            <Chip icon="clock" label={lengthLabel(minutes)} onPress={() => setChoosingLength(true)} />
          </ChipRow>
          {events.isLoading ? (
            <Muted>Finding free time…</Muted>
          ) : slots.length ? (
            <>
              <Muted>Free time</Muted>
              <View style={styles.slots}>
                {slots.map((slot: { start: Date; end: Date }) => {
                  const start = wallDateToInstant(slot.start, timeZone);
                  return (
                    <Chip
                      key={slot.start.toISOString()}
                      label={`${formatTime(start, timeZone)} – ${formatTime(wallDateToInstant(slot.end, timeZone), timeZone)}`}
                      onPress={() => schedule(start)}
                    />
                  );
                })}
              </View>
            </>
          ) : (
            <Muted>{day === today && now.getHours() >= 23 ? "The day is nearly over." : "No free gap that long on this day."}</Muted>
          )}
          <Text onPress={atTime} style={[styles.link, { color: theme.accent }]}>
            {create.isPending ? "Scheduling…" : "Pick a start time"}
          </Text>
        </View>
      </Card>
      <OptionSheet
        visible={choosingLength}
        title="Block length"
        options={BLOCK_LENGTH_OPTIONS.map((value: number) => ({ value, label: lengthLabel(value) }))}
        selected={minutes}
        onSelect={setMinutes}
        onClose={() => setChoosingLength(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.lg, gap: spacing.md },
  slots: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  link: { fontSize: 14, fontWeight: "600" },
});
