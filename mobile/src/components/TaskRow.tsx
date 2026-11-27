import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Checkbox, ListItem } from "@/components/ui";
import { PRIORITY_LABELS } from "@/data/tasks";
import { dueKey, dueLabel } from "@/lib/time";
import { spacing, useTheme, type Theme } from "@/lib/theme";
import type { Task, TaskPriority } from "@/lib/types";

export function priorityColor(priority: TaskPriority | undefined, theme: Theme) {
  if (priority === "urgent") return theme.danger;
  if (priority === "high") return theme.warning;
  return undefined;
}

type RowTask = Pick<Task, "id" | "title" | "due_date" | "priority"> & Partial<Task>;

export function TaskRow({
  task,
  today,
  onToggle,
  last,
  note,
}: {
  task: RowTask;
  today: string;
  onToggle?: (task: RowTask, done: boolean) => void;
  last?: boolean;
  // Replaces the due-date label, e.g. "Overdue" on Today.
  note?: { label: string; color?: string };
}) {
  const theme = useTheme();
  const done = task.status === "done";
  const key = dueKey(task.due_date);
  const late = !done && key !== "" && key < today;
  const meta = [
    task.project_name || (task.project_id ? "Project" : "Personal"),
    task.subtask_count ? `${task.subtask_done_count ?? 0}/${task.subtask_count} subtasks` : null,
    task.status === "in_progress" ? "In progress" : task.status === "on_hold" ? "On hold" : null,
  ].filter(Boolean).join(" · ");
  const label = note?.label ?? dueLabel(task.due_date, today);
  const labelColor = note?.color ?? (late ? theme.danger : theme.muted);
  const flag = priorityColor(task.priority, theme);

  return (
    <ListItem
      title={task.title}
      subtitle={meta}
      struck={done}
      last={last}
      onPress={() => router.push(`/task/${task.id}`)}
      left={onToggle ? <Checkbox round checked={done} label={done ? "Mark not done" : "Mark done"} onPress={() => onToggle(task, !done)} /> : undefined}
      right={
        label || flag ? (
          <View style={styles.right}>
            {label ? <Text style={[styles.due, { color: labelColor }]}>{label}</Text> : null}
            {flag && !done ? <Text style={[styles.priority, { color: flag }]}>{PRIORITY_LABELS[task.priority]}</Text> : null}
          </View>
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  right: { alignItems: "flex-end", gap: 2, marginLeft: spacing.sm },
  due: { fontSize: 12, fontWeight: "500" },
  priority: { fontSize: 11, fontWeight: "600" },
});
