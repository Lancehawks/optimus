import { useState } from "react";
import { Alert, StyleSheet, TextInput, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { formatEstimate } from "@shared/taskEstimate.js";
import { OptionSheet } from "@/components/OptionSheet";
import { TaskSchedule } from "@/components/TaskSchedule";
import { Button, Card, Checkbox, Chip, ChipRow, ErrorState, ListItem, Loading, Muted, Row, Screen, SectionTitle } from "@/components/ui";
import { useProjects } from "@/data/projects";
import { PRIORITY_LABELS, STATUS_LABELS, useTask, useTaskMutations } from "@/data/tasks";
import { pickDate } from "@/lib/pickers";
import { dueKey, dueLabel, todayKey, useTimeZone } from "@/lib/time";
import { radius, spacing, useTheme } from "@/lib/theme";
import type { TaskDetail, TaskPriority, TaskStatus } from "@/lib/types";

const ESTIMATES = [null, 15, 30, 60, 90, 120, 180, 240, 480];

export default function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const task = useTask(id);
  if (task.isLoading) return <Screen edges={[]}><Loading /></Screen>;
  if (!task.data) return <Screen edges={[]}><ErrorState error={task.error} onRetry={task.refetch} /></Screen>;
  return <TaskBody key={task.data.id} data={task.data} />;
}

// The text fields start from the loaded task and save when they lose focus.
function TaskBody({ data }: { data: TaskDetail }) {
  const theme = useTheme();
  const timeZone = useTimeZone();
  const today = todayKey(timeZone);
  const projects = useProjects();
  const { update, remove, addSubtask, updateSubtask, deleteSubtask } = useTaskMutations();
  const [title, setTitle] = useState(data.title);
  const [description, setDescription] = useState(data.description ?? "");
  const [newSubtask, setNewSubtask] = useState("");
  const [sheet, setSheet] = useState<"project" | "estimate" | null>(null);

  const save = (changes: Parameters<typeof update.mutate>[0]["changes"]) =>
    update.mutate({ id: data.id, changes }, { onError: (error) => Alert.alert("Couldn't save", error.message) });

  const saveTitle = () => {
    const next = title.trim();
    if (!next) setTitle(data.title);
    else if (next !== data.title) save({ title: next });
  };
  const saveDescription = () => {
    if (description !== (data.description ?? "")) save({ description: description.trim() ? description : null });
  };

  const chooseDue = async () => {
    const picked = await pickDate(dueKey(data.due_date) || today, { clearable: true });
    if (picked !== undefined) save({ dueDate: picked });
  };

  const confirmDelete = () =>
    Alert.alert("Delete task?", `"${data.title}" and its subtasks will be deleted.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => remove.mutate(data.id, { onSuccess: () => router.back(), onError: (error) => Alert.alert("Couldn't delete", error.message) }),
      },
    ]);

  const submitSubtask = () => {
    const value = newSubtask.trim();
    if (!value) return;
    addSubtask.mutate({ taskId: data.id, title: value }, { onSuccess: () => setNewSubtask(""), onError: (error) => Alert.alert("Couldn't add", error.message) });
  };

  const projectName = data.project_id ? projects.data?.find((project) => project.id === data.project_id)?.name ?? data.project_name ?? "Project" : "Personal";
  const subtasks = data.subtasks ?? [];

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: data.project_name || "Task" }} />
      <View style={styles.titleRow}>
        <Checkbox round checked={data.status === "done"} label="Done" onPress={() => save({ status: data.status === "done" ? "todo" : "done" })} />
        <TextInput
          value={title}
          onChangeText={setTitle}
          onBlur={saveTitle}
          onSubmitEditing={saveTitle}
          multiline
          submitBehavior="blurAndSubmit"
          maxLength={255}
          style={[styles.title, { color: theme.heading }]}
        />
      </View>

      <ChipRow>
        {(Object.keys(STATUS_LABELS) as TaskStatus[]).map((status) => (
          <Chip key={status} label={STATUS_LABELS[status]} selected={data.status === status} onPress={() => save({ status })} />
        ))}
      </ChipRow>
      <ChipRow>
        {(Object.keys(PRIORITY_LABELS) as TaskPriority[]).map((priority) => (
          <Chip key={priority} icon="flag" label={PRIORITY_LABELS[priority]} selected={data.priority === priority} onPress={() => save({ priority })} />
        ))}
      </ChipRow>

      <Card>
        <ListItem
          title="Due"
          right={<Muted>{data.due_date ? dueLabel(data.due_date, today) : "No date"}</Muted>}
          onPress={chooseDue}
        />
        <ListItem title="Project" right={<Muted>{projectName}</Muted>} onPress={() => setSheet("project")} />
        <ListItem
          title="Estimate"
          right={<Muted>{data.estimated_minutes ? formatEstimate(data.estimated_minutes) : "None"}</Muted>}
          onPress={() => setSheet("estimate")}
          last={!data.recurrence_rule}
        />
        {data.recurrence_rule ? <Row title="Repeats" description={`${data.recurrence_rule[0].toUpperCase()}${data.recurrence_rule.slice(1)}, a new task appears when this one is done.`} last /> : null}
      </Card>

      <TextInput
        value={description}
        onChangeText={setDescription}
        onBlur={saveDescription}
        placeholder="Add notes"
        placeholderTextColor={theme.muted}
        multiline
        maxLength={10000}
        style={[styles.description, { color: theme.body, backgroundColor: theme.surface, borderColor: theme.border }]}
      />

      <SectionTitle>{subtasks.length ? `Subtasks · ${subtasks.filter((item) => item.status === "done").length}/${subtasks.length}` : "Subtasks"}</SectionTitle>
      <Card>
        {subtasks.map((subtask) => {
          const done = subtask.status === "done";
          const flip = () => updateSubtask.mutate({ taskId: data.id, subtaskId: subtask.id, changes: { status: done ? "todo" : "done" } });
          return (
            <ListItem
              key={subtask.id}
              title={subtask.title}
              struck={done}
              onPress={flip}
              onLongPress={() =>
                Alert.alert("Delete subtask?", subtask.title, [
                  { text: "Cancel", style: "cancel" },
                  { text: "Delete", style: "destructive", onPress: () => deleteSubtask.mutate({ taskId: data.id, subtaskId: subtask.id }) },
                ])
              }
              left={<Checkbox checked={done} label={subtask.title} onPress={flip} />}
            />
          );
        })}
        <View style={styles.addRow}>
          <TextInput
            value={newSubtask}
            onChangeText={setNewSubtask}
            onSubmitEditing={submitSubtask}
            submitBehavior="submit"
            placeholder="Add a subtask"
            placeholderTextColor={theme.muted}
            returnKeyType="done"
            maxLength={255}
            style={[styles.addInput, { color: theme.heading }]}
          />
        </View>
      </Card>
      {subtasks.length ? <Muted>Long-press a subtask to delete it.</Muted> : null}

      {data.status !== "done" ? <TaskSchedule task={data} timeZone={timeZone} /> : null}

      {data.dependencies?.length ? (
        <>
          <SectionTitle>Waiting on</SectionTitle>
          <Card>
            {data.dependencies.map((dependency, index) => (
              <ListItem
                key={dependency.id}
                title={dependency.title}
                struck={dependency.status === "done"}
                last={index === data.dependencies.length - 1}
                onPress={() => router.push(`/task/${dependency.id}`)}
              />
            ))}
          </Card>
        </>
      ) : null}

      <View style={styles.footer}>
        <Button label="Delete task" variant="danger" onPress={confirmDelete} loading={remove.isPending} />
      </View>

      <OptionSheet
        visible={sheet === "project"}
        title="Project"
        options={[{ value: null as string | null, label: "Personal", description: "Only you can see it" }, ...(projects.data ?? []).map((project) => ({ value: project.id as string | null, label: project.name }))]}
        selected={data.project_id}
        onSelect={(projectId) => projectId !== data.project_id && save({ projectId })}
        onClose={() => setSheet(null)}
      />
      <OptionSheet
        visible={sheet === "estimate"}
        title="Time estimate"
        options={ESTIMATES.map((minutes) => ({ value: minutes, label: minutes ? formatEstimate(minutes) : "None" }))}
        selected={data.estimated_minutes ?? null}
        onSelect={(estimatedMinutes) => save({ estimatedMinutes })}
        onClose={() => setSheet(null)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md, paddingTop: 6 },
  title: { flex: 1, fontSize: 22, fontWeight: "600", padding: 0, marginTop: -4 },
  description: { minHeight: 96, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: spacing.md, fontSize: 15, textAlignVertical: "top" },
  addRow: { paddingHorizontal: spacing.lg },
  addInput: { minHeight: 48, fontSize: 15 },
  footer: { marginTop: spacing.lg },
});
