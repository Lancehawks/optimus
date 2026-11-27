import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { router, Stack, usePreventRemove } from "expo-router";
import { getEventDisplayColor } from "@shared/eventDisplay.js";
import { OptionSheet } from "@/components/OptionSheet";
import { TaskRow } from "@/components/TaskRow";
import { Button, Card, ErrorState, ListItem, Loading, Muted, Screen, SectionTitle } from "@/components/ui";
import { useEvents } from "@/data/calendar";
import { SNOOZE_OPTIONS, useApplyDayPlan, useDayPlanBlocks, useDayPlanStatus, useReviewPrompt, type PlannedBlock } from "@/data/review";
import { useTaskList, useTaskMutations } from "@/data/tasks";
import { pickTime } from "@/lib/pickers";
import { dayBounds, dueKey, formatClock, formatDayKey, formatTime, todayKey, useTimeZone, wallToInstant } from "@/lib/time";
import { radius, spacing, useTheme } from "@/lib/theme";
import type { DayPlanTemplateBlock } from "@/lib/types";

// The morning review (the web's MorningReviewModal): today's schedule, the
// tasks due or overdue, and the day plan to put on the calendar.

const EVENT_LIMIT = 6;
const TASK_LIMIT = 8;
const TIME = /^\d{2}:\d{2}$/;

type EditableBlock = { key: string; title: string; start: string; end: string; color?: string | null };

function editable(blocks: DayPlanTemplateBlock[]): EditableBlock[] {
  return blocks.map((block, index) => ({
    key: block.id || String(index),
    title: block.title,
    start: String(block.start_time || "").slice(0, 5),
    end: String(block.end_time || "").slice(0, 5),
    color: block.color,
  }));
}

function DayPlan({ blocks, today, timeZone }: { blocks: DayPlanTemplateBlock[]; today: string; timeZone: string }) {
  const theme = useTheme();
  const status = useDayPlanStatus(today);
  const apply = useApplyDayPlan();
  const [editing, setEditing] = useState<EditableBlock[] | null>(null);
  const preview = useMemo(() => editable(blocks), [blocks]);
  const shown = editing ?? preview;

  const send = (kind: "accepted" | "edited" | "rejected") => {
    const list = kind === "edited" ? editing ?? [] : preview;
    let planned: PlannedBlock[] = [];
    if (kind !== "rejected") {
      for (const [index, block] of list.entries()) {
        const name = block.title.trim() || `Block ${index + 1}`;
        if (!block.title.trim()) return Alert.alert("Name every block", `${name} needs a title.`);
        if (!TIME.test(block.start) || !TIME.test(block.end) || block.end <= block.start) {
          return Alert.alert("Check the times", `"${name}" must end after it starts.`);
        }
      }
      // Same request as the web: wall times on today, in the member's zone.
      planned = list.map((block) => ({
        title: block.title.trim(),
        start_time: wallToInstant(today, block.start, timeZone).toISOString(),
        end_time: wallToInstant(today, block.end, timeZone).toISOString(),
        color: block.color,
      }));
    }
    apply.mutate(
      { date: today, status: kind, blocks: planned },
      {
        onSuccess: (result) => {
          setEditing(null);
          if (result.googleError) Alert.alert("Plan saved", "Google sync is pending. Sync again from the Calendar tab.");
        },
        onError: (error) => Alert.alert("Couldn't apply the plan", error.message),
      }
    );
  };

  const change = (key: string, changes: Partial<EditableBlock>) =>
    setEditing((list) => (list ?? []).map((block) => (block.key === key ? { ...block, ...changes } : block)));

  const choose = async (block: EditableBlock, field: "start" | "end") => {
    const picked = await pickTime(TIME.test(block[field]) ? block[field] : "09:00");
    if (picked) change(block.key, { [field]: picked });
  };

  const decided = status.data;
  return (
    <>
      <SectionTitle>{decided ? `Day plan · ${decided === "rejected" ? "Skipped" : "Applied"}` : "Day plan"}</SectionTitle>
      {status.isLoading ? (
        <Card><Loading /></Card>
      ) : decided && !editing ? (
        <Card>
          <ListItem
            title={decided === "rejected" ? "Today's plan was skipped" : "Today's plan is on your calendar"}
            subtitle={decided === "rejected" ? "Add it anyway if your day changed." : "Applying again replaces today's blocks."}
            last
          />
          <View style={styles.planActions}>
            <View style={styles.flex}><Button label={decided === "rejected" ? "Add to calendar" : "Apply again"} variant="secondary" onPress={() => send("accepted")} loading={apply.isPending} /></View>
          </View>
        </Card>
      ) : (
        <Card>
          {shown.length === 0 ? <ListItem title="No blocks left" subtitle="Cancel to start again from your plan." last /> : null}
          {shown.map((block, index) =>
            editing ? (
              <View key={block.key} style={[styles.editRow, index < shown.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border }]}>
                <View style={[styles.bar, { backgroundColor: block.color || theme.accent }]} />
                <View style={styles.flex}>
                  <TextInput
                    value={block.title}
                    onChangeText={(title) => change(block.key, { title })}
                    maxLength={255}
                    accessibilityLabel="Block title"
                    style={[styles.editTitle, { color: theme.heading, borderBottomColor: theme.border }]}
                  />
                  <View style={styles.times}>
                    <Pressable onPress={() => choose(block, "start")} style={[styles.time, { borderColor: theme.border }]} accessibilityLabel="Start time">
                      <Text style={[styles.timeText, { color: theme.heading }]}>{formatClock(block.start)}</Text>
                    </Pressable>
                    <Muted>to</Muted>
                    <Pressable onPress={() => choose(block, "end")} style={[styles.time, { borderColor: theme.border }]} accessibilityLabel="End time">
                      <Text style={[styles.timeText, { color: theme.heading }]}>{formatClock(block.end)}</Text>
                    </Pressable>
                  </View>
                </View>
                <Pressable
                  hitSlop={8}
                  accessibilityLabel={`Remove ${block.title}`}
                  onPress={() => setEditing((list) => (list ?? []).filter((item) => item.key !== block.key))}
                >
                  <Feather name="x" size={18} color={theme.muted} />
                </Pressable>
              </View>
            ) : (
              <ListItem
                key={block.key}
                title={block.title}
                subtitle={`${formatClock(block.start)} – ${formatClock(block.end)}`}
                last={index === shown.length - 1}
                left={<View style={[styles.bar, { backgroundColor: block.color || theme.accent }]} />}
              />
            )
          )}
          <View style={styles.planActions}>
            {editing ? (
              <>
                <View style={styles.flex}>
                  <Button label={`Add ${editing.length} to calendar`} onPress={() => send("edited")} loading={apply.isPending} disabled={!editing.length} />
                </View>
                <Button label="Cancel" variant="secondary" onPress={() => setEditing(null)} disabled={apply.isPending} />
              </>
            ) : (
              <>
                <View style={styles.flex}><Button label="Add to calendar" onPress={() => send("accepted")} loading={apply.isPending && apply.variables?.status === "accepted"} disabled={apply.isPending} /></View>
                <Button label="Adjust" variant="secondary" onPress={() => setEditing(editable(blocks))} disabled={apply.isPending} />
                <Button label="Skip" variant="secondary" onPress={() => send("rejected")} loading={apply.isPending && apply.variables?.status === "rejected"} disabled={apply.isPending} />
              </>
            )}
          </View>
        </Card>
      )}
    </>
  );
}

export default function Review() {
  const theme = useTheme();
  const timeZone = useTimeZone();
  const today = todayKey(timeZone);
  const prompt = useReviewPrompt(timeZone);
  const bounds = useMemo(() => dayBounds(today, timeZone), [today, timeZone]);
  const events = useEvents(bounds.start, bounds.end);
  const tasks = useTaskList({ status: "open", sort: "due_date" });
  const blocks = useDayPlanBlocks();
  const { update } = useTaskMutations();
  const [snoozing, setSnoozing] = useState(false);
  const [done, setDone] = useState(false);
  const pendingLeave = useRef<(() => void) | null>(null);

  // Leaving the review counts as done for today, as closing it does on the
  // web. Snooze is the way to see it again sooner.
  usePreventRemove(!done, ({ repeat }) => {
    pendingLeave.current = repeat;
    void prompt.dismiss();
    setDone(true);
  });
  useEffect(() => {
    if (!done) return;
    const leave = pendingLeave.current;
    pendingLeave.current = null;
    if (leave) leave();
    else router.back();
  }, [done]);

  const finish = () => {
    void prompt.dismiss();
    setDone(true);
  };
  const snooze = async (ms: number) => {
    await prompt.snooze(ms);
    setDone(true);
  };

  const sortedEvents = useMemo(
    () => [...(events.data ?? [])].sort((a, b) => Number(b.all_day) - Number(a.all_day) || Date.parse(a.start_time) - Date.parse(b.start_time)),
    [events.data]
  );
  // Sorted by due date, so the first page holds everything due by today.
  const dueTasks = useMemo(() => {
    const all = tasks.data?.pages[0]?.tasks ?? [];
    return all.filter((task) => {
      const key = dueKey(task.due_date);
      return key && key <= today;
    });
  }, [tasks.data, today]);
  const overdue = dueTasks.filter((task) => dueKey(task.due_date) < today).length;

  return (
    <Screen edges={["bottom"]}>
      <Stack.Screen options={{ title: "Morning review" }} />
      <View>
        <Text style={[styles.overline, { color: theme.muted }]}>{formatDayKey(today, { weekday: "long" })}</Text>
        <Text style={[styles.date, { color: theme.heading }]}>{formatDayKey(today, { month: "long", day: "numeric", year: "numeric" })}</Text>
      </View>

      <SectionTitle action="Calendar" onAction={() => router.push(`/calendar?date=${today}`)}>Schedule</SectionTitle>
      <Card>
        {events.isLoading ? (
          <Loading />
        ) : events.error ? (
          <ErrorState error={events.error} onRetry={() => void events.refetch()} />
        ) : sortedEvents.length === 0 ? (
          <ListItem title="Nothing on the calendar today" last />
        ) : (
          <>
            {sortedEvents.slice(0, EVENT_LIMIT).map((event, index, list) => (
              <ListItem
                key={event.id}
                title={event.title}
                subtitle={event.all_day ? "All day" : `${formatTime(event.start_time, timeZone)} – ${formatTime(event.end_time, timeZone)}`}
                last={index === list.length - 1 && sortedEvents.length <= EVENT_LIMIT}
                onPress={() => router.push(`/event/${encodeURIComponent(event.id)}`)}
                left={<View style={[styles.bar, { backgroundColor: getEventDisplayColor(event, theme.accent) }]} />}
              />
            ))}
            {sortedEvents.length > EVENT_LIMIT ? (
              <ListItem title={`+${sortedEvents.length - EVENT_LIMIT} more events`} onPress={() => router.push(`/calendar?date=${today}&view=day`)} last />
            ) : null}
          </>
        )}
      </Card>

      <SectionTitle>{overdue ? `Tasks due · ${overdue} overdue` : "Tasks due"}</SectionTitle>
      <Card>
        {tasks.isLoading ? (
          <Loading />
        ) : tasks.error ? (
          <ErrorState error={tasks.error} onRetry={() => void tasks.refetch()} />
        ) : dueTasks.length === 0 ? (
          <ListItem title="No tasks due today" last />
        ) : (
          <>
            {dueTasks.slice(0, TASK_LIMIT).map((task, index, list) => (
              <TaskRow
                key={task.id}
                task={task}
                today={today}
                note={dueKey(task.due_date) < today ? { label: "Overdue", color: theme.danger } : undefined}
                last={index === list.length - 1 && dueTasks.length <= TASK_LIMIT}
                onToggle={(row, done) => update.mutate({ id: row.id, changes: { status: done ? "done" : "todo" } })}
              />
            ))}
            {dueTasks.length > TASK_LIMIT ? <ListItem title={`+${dueTasks.length - TASK_LIMIT} more tasks`} onPress={() => router.push("/tasks")} last /> : null}
          </>
        )}
      </Card>

      {blocks.data?.length ? <DayPlan blocks={blocks.data} today={today} timeZone={timeZone} /> : null}

      <View style={styles.footer}>
        <Button label="Snooze" variant="secondary" onPress={() => setSnoozing(true)} />
        <View style={styles.flex}><Button label="Let's go" onPress={finish} /></View>
      </View>

      <OptionSheet
        visible={snoozing}
        title="Remind me in"
        options={SNOOZE_OPTIONS}
        onSelect={(ms) => void snooze(ms)}
        onClose={() => setSnoozing(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  overline: { fontSize: 12, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.6 },
  date: { fontSize: 28, fontWeight: "600", marginTop: 4 },
  bar: { width: 3, height: 18, borderRadius: 2 },
  flex: { flex: 1 },
  planActions: { flexDirection: "row", gap: spacing.sm, padding: spacing.md },
  editRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  editTitle: { fontSize: 15, fontWeight: "500", paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  times: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.sm },
  time: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 6 },
  timeText: { fontSize: 13, fontVariant: ["tabular-nums"] },
  footer: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.lg },
});
