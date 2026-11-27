import { useMemo } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { router } from "expo-router";
import { useAuth } from "@/auth/AuthProvider";
import { TaskRow } from "@/components/TaskRow";
import { Card, Checkbox, EmptyState, ErrorState, IconButton, ListItem, Loading, Muted, Screen, SectionTitle } from "@/components/ui";
import { useUnreadCount } from "@/data/notifications";
import { useTaskMutations } from "@/data/tasks";
import { useReviewPrompt } from "@/data/review";
import { useOverview, useRoutines, useToggleRoutine } from "@/data/today";
import { displayName } from "@/lib/api";
import { addDateDays, dateKey, dueKey, formatClock, formatDayKey, formatTime, minutesIntoDay, relativeDayLabel, todayKey, useTimeZone, wallTimeOf, wallToInstant } from "@/lib/time";
import { radius, spacing, useTheme } from "@/lib/theme";
import { useNow } from "@/lib/useNow";
import type { Overview } from "@/lib/types";

type AgendaItem = {
  key: string;
  kind: "event" | "block" | "task";
  day: string;
  title: string;
  when: string;
  source: string;
  start: number;
  end: number;
  href?: string;
};

function greeting(hour: number) {
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

// The Today agenda, built the way the web dashboard builds it: events, the
// day plan's blocks (unless an event already covers one) and due tasks.
function buildAgenda(overview: Overview, today: string, timeZone: string): AgendaItem[] {
  const lastDay = addDateDays(today, 8);
  const eventKeys = new Set(
    overview.events.filter((event) => !event.all_day).map((event) => `${event.title.trim().toLowerCase()}-${dateKey(event.start_time, timeZone)}-${wallTimeOf(event.start_time, timeZone)}`)
  );

  const events: AgendaItem[] = overview.events.flatMap((event) => {
    if (event.all_day) {
      const startDay = event.start_date || dateKey(event.start_time, "UTC");
      const endDay = event.end_date || dateKey(event.end_time, "UTC");
      if (endDay <= today || startDay >= lastDay) return [];
      const start = wallToInstant(startDay < today ? today : startDay, "00:00", timeZone).getTime();
      return [{ key: `event-${event.id}`, kind: "event", day: startDay < today ? today : startDay, title: event.title, when: "All day", source: event.project_name || "Calendar", start, end: Number.MAX_SAFE_INTEGER, href: `/event/${encodeURIComponent(event.id)}` }];
    }
    const day = dateKey(event.start_time, timeZone);
    return [{
      key: `event-${event.id}`,
      kind: "event",
      day: day < today ? today : day,
      title: event.title,
      when: formatTime(event.start_time, timeZone),
      source: event.project_name || "Calendar",
      start: Date.parse(event.start_time),
      end: Date.parse(event.end_time || event.start_time),
      href: `/event/${encodeURIComponent(event.id)}`,
    }];
  });

  const blocks: AgendaItem[] = overview.dayPlanBlocks.flatMap((block) => {
    const time = String(block.start_time || "").slice(0, 5);
    if (!/^\d{2}:\d{2}$/.test(time)) return [];
    if (eventKeys.has(`${block.title.trim().toLowerCase()}-${today}-${time}`)) return [];
    try {
      const endTime = String(block.end_time || time).slice(0, 5);
      return [{
        key: `block-${block.id}`,
        kind: "block",
        day: today,
        title: block.title,
        when: formatClock(time),
        source: "Day plan",
        start: wallToInstant(today, time, timeZone).getTime(),
        end: wallToInstant(today, endTime, timeZone).getTime(),
      }];
    } catch {
      return [];
    }
  });

  const tasks: AgendaItem[] = overview.upcomingTasks.flatMap((task) => {
    const day = dueKey(task.due_date);
    if (!day || day < today || day >= lastDay) return [];
    const end = wallToInstant(day, "23:59", timeZone).getTime();
    return [{ key: `task-${task.id}`, kind: "task", day, title: task.title, when: "Due", source: task.project_name || "Personal", start: end, end, href: `/task/${task.id}` }];
  });

  return [...events, ...blocks, ...tasks].sort((a, b) => a.start - b.start);
}

function AgendaRow({ item, now, last }: { item: AgendaItem; now: number; last?: boolean }) {
  const theme = useTheme();
  const past = item.end < now;
  const current = !past && item.start <= now && item.kind !== "task" && item.when !== "All day";
  const icon = item.kind === "task" ? "circle" : item.kind === "block" ? "clock" : null;
  return (
    <ListItem
      title={item.title}
      subtitle={item.source}
      dimmed={past}
      last={last}
      onPress={item.href ? () => router.push(item.href as never) : undefined}
      left={
        <View style={styles.when}>
          <Text style={[styles.whenText, { color: current ? theme.accent : theme.muted }]}>{item.when}</Text>
          {icon ? <Feather name={icon} size={12} color={theme.muted} /> : <View style={[styles.eventBar, { backgroundColor: theme.accent }]} />}
        </View>
      }
    />
  );
}

// Offered until the review is done or dismissed for the day, as on the web.
function PlanDayPrompt({ timeZone }: { timeZone: string }) {
  const theme = useTheme();
  const prompt = useReviewPrompt(timeZone);
  if (!prompt.visible) return null;
  return (
    <Pressable
      onPress={() => router.push("/review")}
      style={({ pressed }) => [styles.prompt, { backgroundColor: pressed ? theme.pressed : theme.surface, borderColor: theme.border }]}
    >
      <View style={[styles.promptIcon, { backgroundColor: theme.accentSoft }]}>
        <Feather name="sunrise" size={16} color={theme.accent} />
      </View>
      <View style={styles.promptText}>
        <Text style={[styles.promptTitle, { color: theme.heading }]}>Plan your day</Text>
        <Text style={[styles.promptBody, { color: theme.muted }]}>Review today&apos;s schedule and tasks, then apply your day plan.</Text>
      </View>
      <Pressable hitSlop={10} accessibilityLabel="Not today" onPress={() => void prompt.dismiss()}>
        <Feather name="x" size={18} color={theme.muted} />
      </Pressable>
    </Pressable>
  );
}

function Routines() {
  const theme = useTheme();
  const { data, isLoading, error, refetch } = useRoutines();
  const toggle = useToggleRoutine();
  const items = (data?.sections ?? []).flatMap((section) => section.items.map((item) => ({ ...item, section: section.name })));
  const done = items.filter((item) => Boolean(data?.todayLogs[item.id])).length;

  return (
    <>
      <SectionTitle>{items.length ? `Routines · ${done}/${items.length}` : "Routines"}</SectionTitle>
      <Card>
        {isLoading ? (
          <Loading />
        ) : error ? (
          <ErrorState error={error} onRetry={refetch} />
        ) : items.length === 0 ? (
          <ListItem title="No routines yet" subtitle="Create daily routines on the web, under Routines." last />
        ) : (
          <>
            <View style={[styles.progressTrack, { backgroundColor: theme.border }]}>
              <View style={[styles.progressFill, { backgroundColor: theme.success, width: `${Math.round((done / items.length) * 100)}%` }]} />
            </View>
            {items.map((item, index) => {
              const checked = Boolean(data?.todayLogs[item.id]);
              const flip = () =>
                toggle.mutate(
                  { itemId: item.id, completed: !checked },
                  { onError: () => Alert.alert("Couldn't update", `"${item.name}" couldn't be updated. Try again.`) }
                );
              return (
                <ListItem
                  key={item.id}
                  title={item.name}
                  subtitle={item.section}
                  struck={checked}
                  last={index === items.length - 1}
                  onPress={flip}
                  left={<Checkbox checked={checked} label={item.name} onPress={flip} />}
                />
              );
            })}
          </>
        )}
      </Card>
    </>
  );
}

export default function Today() {
  const theme = useTheme();
  const { user } = useAuth();
  const timeZone = useTimeZone();
  const today = todayKey(timeZone);
  const overview = useOverview(timeZone);
  const routines = useRoutines();
  const unread = useUnreadCount();
  const { update } = useTaskMutations();
  const now = useNow();

  const agenda = useMemo(() => (overview.data ? buildAgenda(overview.data, today, timeZone) : []), [overview.data, today, timeZone]);
  const todayItems = agenda.filter((item) => item.day === today);
  const later = useMemo(() => {
    const groups = new Map<string, AgendaItem[]>();
    for (const item of agenda) {
      if (item.day === today) continue;
      groups.set(item.day, [...(groups.get(item.day) ?? []), item]);
    }
    return [...groups.entries()].slice(0, 4);
  }, [agenda, today]);

  const attention = overview.data?.attentionTasks ?? [];
  const metrics = overview.data?.metrics ?? {};
  const eventsToday = todayItems.filter((item) => item.kind === "event").length;
  const summary = [
    metrics.attentionCount ? `${plural(metrics.attentionCount, "item")} need${metrics.attentionCount === 1 ? "s" : ""} attention` : null,
    metrics.dueToday ? `${plural(metrics.dueToday, "task")} due today` : null,
    eventsToday ? `${plural(eventsToday, "event")} on the calendar` : null,
  ].filter(Boolean);

  const hour = Math.floor(minutesIntoDay(now, timeZone) / 60);
  const name = displayName(user).split(/[\s@]/)[0];

  const attentionLabel = (task: (typeof attention)[number]) => {
    const key = dueKey(task.due_date);
    if (key && key < today) return { label: "Overdue", color: theme.danger };
    if (Number(task.blocking_count) > 0) return { label: "Blocked", color: theme.danger };
    if (task.status === "on_hold") return { label: "On hold", color: theme.warning };
    if (task.priority === "urgent") return { label: "Urgent", color: theme.danger };
    return { label: "High", color: theme.warning };
  };

  return (
    <Screen
      title={name ? `${greeting(hour)}, ${name}` : greeting(hour)}
      subtitle={formatDayKey(today, { weekday: "long", month: "long", day: "numeric" })}
      actions={<IconButton icon="bell" label="Notifications" badge={unread.data} onPress={() => router.push("/notifications")} />}
      refreshing={overview.isRefetching || routines.isRefetching}
      onRefresh={() => {
        overview.refetch();
        routines.refetch();
        unread.refetch();
      }}
    >
      {overview.data ? (
        <Muted>
          {summary.length
            ? `${summary.join(", ").replace(/, ([^,]*)$/, " and $1")}.`.replace(/^./, (letter) => letter.toUpperCase())
            : "Nothing is pressing. A good day to move one meaningful thing forward."}
        </Muted>
      ) : null}

      <PlanDayPrompt timeZone={timeZone} />

      <SectionTitle action="Calendar" onAction={() => router.push("/calendar")}>Agenda</SectionTitle>
      <Card>
        {overview.isLoading ? (
          <Loading />
        ) : overview.error ? (
          <ErrorState error={overview.error} onRetry={overview.refetch} />
        ) : todayItems.length === 0 ? (
          <ListItem title="Nothing scheduled today" subtitle="Your time is your own." last />
        ) : (
          todayItems.map((item, index) => <AgendaRow key={item.key} item={item} now={now} last={index === todayItems.length - 1} />)
        )}
      </Card>

      <Routines />

      {overview.data ? (
        <>
          <SectionTitle action="All tasks" onAction={() => router.push("/tasks")}>Needs attention</SectionTitle>
          <Card>
            {attention.length === 0 ? (
              <ListItem title="You're clear" subtitle="Nothing overdue, blocked or marked urgent." last />
            ) : (
              attention.slice(0, 6).map((task, index, list) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  today={today}
                  note={attentionLabel(task)}
                  last={index === list.length - 1}
                  onToggle={(row, done) => update.mutate({ id: row.id, changes: { status: done ? "done" : "todo" } })}
                />
              ))
            )}
          </Card>

          <SectionTitle>Coming up</SectionTitle>
          {later.length === 0 ? (
            <Card>
              <ListItem title="Nothing else this week" last />
            </Card>
          ) : (
            later.map(([day, items]) => (
              <View key={day} style={styles.group}>
                <Pressable onPress={() => router.push(`/calendar?date=${day}`)}>
                  <Text style={[styles.groupLabel, { color: theme.body }]}>{relativeDayLabel(day, today)}</Text>
                </Pressable>
                <Card>
                  {items.slice(0, 4).map((item, index, list) => (
                    <AgendaRow key={item.key} item={item} now={now} last={index === list.length - 1} />
                  ))}
                </Card>
              </View>
            ))
          )}
        </>
      ) : null}

      {!overview.isLoading && !overview.data && !overview.error ? <EmptyState title="Today" message="Pull to refresh." /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  when: { width: 64, gap: 4 },
  whenText: { fontSize: 12, fontVariant: ["tabular-nums"] },
  eventBar: { width: 3, height: 12, borderRadius: 2 },
  progressTrack: { height: 3 },
  progressFill: { height: 3, borderRadius: radius.sm },
  group: { gap: spacing.sm },
  groupLabel: { fontSize: 14, fontWeight: "600" },
  prompt: { flexDirection: "row", alignItems: "center", gap: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: spacing.md },
  promptIcon: { width: 32, height: 32, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  promptText: { flex: 1, gap: 2 },
  promptTitle: { fontSize: 15, fontWeight: "600" },
  promptBody: { fontSize: 12, lineHeight: 16 },
});
