import { useState } from "react";
import { Alert, StyleSheet, Switch, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { OptionSheet } from "@/components/OptionSheet";
import { Button, Card, ErrorState, ListItem, Loading, Muted, Row, Screen, TextField } from "@/components/ui";
import { useEvent, useEventMutations, type EventInput } from "@/data/calendar";
import { useProjects } from "@/data/projects";
import { pickDate, pickTime } from "@/lib/pickers";
import { addDateDays, dateKey, formatClock, relativeDayLabel, todayKey, useTimeZone, wallTimeOf, wallToInstant } from "@/lib/time";
import { spacing, useTheme } from "@/lib/theme";
import type { CalendarEvent } from "@/lib/types";

const REPEATS = [
  { value: "", label: "Doesn't repeat" },
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every week" },
  { value: "monthly", label: "Every month" },
  { value: "yearly", label: "Every year" },
];

function addMinutes(time: string, minutes: number) {
  const [hours, mins] = time.split(":").map(Number);
  const total = Math.min(hours * 60 + mins + minutes, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

// Creates an event, or edits one with `id`. Repeating events keep their times
// here (change those on the web); everything else can be edited.
type FormValues = {
  title: string;
  location: string;
  description: string;
  allDay: boolean;
  startDay: string;
  endDay: string;
  startTime: string;
  endTime: string;
  projectId: string | null;
  repeat: string;
};

function valuesFor(event: CalendarEvent, timeZone: string): FormValues {
  const base = {
    title: event.title,
    location: event.location ?? "",
    description: event.description ?? "",
    allDay: event.all_day,
    projectId: event.project_id,
    repeat: event.recurrence_rule ?? "",
  };
  if (event.all_day) {
    return {
      ...base,
      startDay: event.start_date || event.start_time.slice(0, 10),
      endDay: addDateDays(event.end_date || event.end_time.slice(0, 10), -1),
      startTime: "09:00",
      endTime: "10:00",
    };
  }
  return {
    ...base,
    startDay: dateKey(event.start_time, timeZone),
    endDay: dateKey(event.end_time, timeZone),
    startTime: wallTimeOf(event.start_time, timeZone),
    endTime: wallTimeOf(event.end_time, timeZone),
  };
}

export default function EditEvent() {
  const params = useLocalSearchParams<{ id?: string; date?: string; minutes?: string }>();
  const timeZone = useTimeZone();
  const today = todayKey(timeZone);
  const existing = useEvent(params.id);

  if (params.id) {
    if (existing.isLoading) return <Screen edges={[]}><Loading /></Screen>;
    if (!existing.data) return <Screen edges={[]}><ErrorState error={existing.error} onRetry={existing.refetch} /></Screen>;
    return <EventForm id={params.id} event={existing.data} initial={valuesFor(existing.data, timeZone)} />;
  }

  const minutes = params.minutes ? Number(params.minutes) : null;
  const start = minutes !== null && Number.isFinite(minutes)
    ? `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`
    : "09:00";
  const day = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today;
  return (
    <EventForm
      initial={{ title: "", location: "", description: "", allDay: false, startDay: day, endDay: day, startTime: start, endTime: addMinutes(start, 60), projectId: null, repeat: "" }}
    />
  );
}

function EventForm({ id, event, initial }: { id?: string; event?: CalendarEvent; initial: FormValues }) {
  const theme = useTheme();
  const timeZone = useTimeZone();
  const today = todayKey(timeZone);
  const projects = useProjects();
  const { create, update } = useEventMutations();
  const [title, setTitle] = useState(initial.title);
  const [location, setLocation] = useState(initial.location);
  const [description, setDescription] = useState(initial.description);
  const [allDay, setAllDay] = useState(initial.allDay);
  const [startDay, setStartDay] = useState(initial.startDay);
  const [endDay, setEndDay] = useState(initial.endDay);
  const [startTime, setStartTime] = useState(initial.startTime);
  const [endTime, setEndTime] = useState(initial.endTime);
  const [projectId, setProjectId] = useState<string | null>(initial.projectId);
  const [repeat, setRepeat] = useState(initial.repeat);
  const [sheet, setSheet] = useState<"project" | "repeat" | null>(null);

  const editing = Boolean(id);
  const repeats = editing && Boolean(event?.recurrence_rule);

  const chooseStartDay = async () => {
    const picked = await pickDate(startDay);
    if (!picked) return;
    // Keep the event's length in days when its start moves.
    const span = Math.round((Date.parse(endDay) - Date.parse(startDay)) / 86_400_000);
    setStartDay(picked);
    setEndDay(addDateDays(picked, Math.max(0, span)));
  };
  const chooseEndDay = async () => {
    const picked = await pickDate(endDay);
    if (picked) setEndDay(picked);
  };
  const chooseStartTime = async () => {
    const picked = await pickTime(startTime);
    if (!picked) return;
    const [sh, sm] = startTime.split(":").map(Number);
    const [eh, em] = endTime.split(":").map(Number);
    const length = Math.max(15, eh * 60 + em - (sh * 60 + sm));
    setStartTime(picked);
    if (startDay === endDay) setEndTime(addMinutes(picked, length));
  };
  const chooseEndTime = async () => {
    const picked = await pickTime(endTime);
    if (picked) setEndTime(picked);
  };

  const save = () => {
    if (!title.trim()) {
      Alert.alert("Add a title");
      return;
    }
    let start: string;
    let end: string;
    try {
      start = allDay ? `${startDay}T00:00:00.000Z` : wallToInstant(startDay, startTime, timeZone).toISOString();
      end = allDay ? `${addDateDays(endDay, 1)}T00:00:00.000Z` : wallToInstant(endDay, endTime, timeZone).toISOString();
    } catch (error) {
      Alert.alert("Check the times", error instanceof Error ? error.message : String(error));
      return;
    }
    if (Date.parse(end) <= Date.parse(start)) {
      Alert.alert("Check the times", "The end must be after the start.");
      return;
    }

    const fields: EventInput = {
      title: title.trim(),
      location: location.trim() || null,
      description: description.trim() || null,
      projectId,
    };
    const times = { all_day: allDay, start_time: start, end_time: end };
    const done = { onSuccess: () => router.back(), onError: (error: Error) => Alert.alert("Couldn't save", error.message) };

    if (id) {
      update.mutate({ id, changes: repeats ? fields : { ...fields, ...times } }, done);
    } else {
      create.mutate({ ...fields, ...times, title: title.trim(), ...(repeat ? { recurrence_rule: repeat } : {}) }, done);
    }
  };

  const projectName = projectId ? projects.data?.find((project) => project.id === projectId)?.name ?? event?.project_name ?? "Project" : "Personal";

  return (
    <Screen edges={["bottom"]}>
      <Stack.Screen options={{ title: editing ? "Edit event" : "New event" }} />
      <TextField label="Title" value={title} onChangeText={setTitle} placeholder="What's happening?" autoFocus={!editing} maxLength={255} />

      <Card>
        <Row title="All day">
          <Switch value={allDay} onValueChange={setAllDay} disabled={repeats} trackColor={{ true: theme.accent }} />
        </Row>
        <ListItem title={allDay ? "Starts" : "Date"} right={<Muted>{relativeDayLabel(startDay, today)}</Muted>} onPress={repeats ? undefined : chooseStartDay} />
        {allDay || startDay !== endDay ? (
          <ListItem title="Ends" right={<Muted>{relativeDayLabel(endDay, today)}</Muted>} onPress={repeats ? undefined : chooseEndDay} />
        ) : null}
        {!allDay ? (
          <>
            <ListItem title="Start" right={<Muted>{formatClock(startTime)}</Muted>} onPress={repeats ? undefined : chooseStartTime} />
            <ListItem title="End" right={<Muted>{formatClock(endTime)}</Muted>} onPress={repeats ? undefined : chooseEndTime} />
          </>
        ) : null}
        <ListItem
          title="Repeat"
          right={<Muted>{REPEATS.find((option) => option.value === repeat)?.label ?? "Repeats"}</Muted>}
          onPress={editing ? undefined : () => setSheet("repeat")}
        />
        <ListItem title="Project" right={<Muted>{projectName}</Muted>} onPress={() => setSheet("project")} last />
      </Card>
      {repeats ? <Muted>This event repeats. Change its times or repeat on the web.</Muted> : null}

      <TextField label="Location" value={location} onChangeText={setLocation} placeholder="Optional" maxLength={255} />
      <TextField
        label="Notes"
        value={description}
        onChangeText={setDescription}
        placeholder="Optional"
        multiline
        maxLength={10000}
        style={[styles.notes, { color: theme.heading, borderColor: theme.border, backgroundColor: theme.surface }]}
      />

      <View style={styles.actions}>
        <Button label={editing ? "Save" : "Create event"} onPress={save} loading={create.isPending || update.isPending} />
      </View>

      <OptionSheet
        visible={sheet === "project"}
        title="Project"
        options={[{ value: null as string | null, label: "Personal", description: "Only you can see it" }, ...(projects.data ?? []).map((project) => ({ value: project.id as string | null, label: project.name, description: "Members see it on their calendar" }))]}
        selected={projectId}
        onSelect={setProjectId}
        onClose={() => setSheet(null)}
      />
      <OptionSheet visible={sheet === "repeat"} title="Repeat" options={REPEATS} selected={repeat} onSelect={setRepeat} onClose={() => setSheet(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  notes: { minHeight: 96, borderWidth: 1, borderRadius: 10, padding: spacing.md, fontSize: 16, textAlignVertical: "top" },
  actions: { marginTop: spacing.md },
});
