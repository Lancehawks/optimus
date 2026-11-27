import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, TextInput, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { parseQuickCapture } from "@shared/quickCaptureParser.js";
import { wallDate } from "@shared/calendarTime.js";
import { Chip } from "@/components/ui";
import { PRIORITY_LABELS, useTaskMutations } from "@/data/tasks";
import { relativeDayLabel, todayKey } from "@/lib/time";
import { radius, spacing, useTheme } from "@/lib/theme";
import type { TaskPriority } from "@/lib/types";

// Type a task the way you'd say it: "Send invoice friday high". The web's
// parser picks out the due date and priority, and the chips show what it found.
export function QuickCapture({ timeZone, projectId, projectName }: { timeZone: string; projectId?: string; projectName?: string }) {
  const theme = useTheme();
  const [text, setText] = useState("");
  const { create } = useTaskMutations();
  const today = todayKey(timeZone);

  const draft = useMemo(
    () => parseQuickCapture(text, { now: wallDate(new Date(), timeZone), forcedType: "task" }),
    [text, timeZone]
  );

  const submit = () => {
    const title = draft.title.trim();
    if (!text.trim() || !title || create.isPending) return;
    create.mutate(
      { title, priority: draft.priority as TaskPriority, dueDate: draft.dueDate || null, projectId: projectId ?? null },
      {
        onSuccess: () => setText(""),
        onError: (error) => Alert.alert("Couldn't add the task", error.message),
      }
    );
  };

  const hasText = text.trim().length > 0;
  return (
    <View style={[styles.box, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.inputRow}>
        <Feather name="plus" size={18} color={theme.muted} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={projectName ? `Add a task to ${projectName}` : "Add a task, e.g. Call Sam tomorrow high"}
          placeholderTextColor={theme.muted}
          style={[styles.input, { color: theme.heading }]}
          returnKeyType="done"
          submitBehavior="submit"
          onSubmitEditing={submit}
          maxLength={255}
        />
        {create.isPending ? (
          <ActivityIndicator color={theme.accent} />
        ) : hasText ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Add task" hitSlop={8} onPress={submit} style={[styles.send, { backgroundColor: theme.accent }]}>
            <Feather name="arrow-up" size={16} color={theme.onAccent} />
          </Pressable>
        ) : null}
      </View>
      {hasText && (draft.dueDate || draft.priority !== "medium") ? (
        <View style={styles.chips}>
          {draft.dueDate ? <Chip icon="calendar" label={relativeDayLabel(draft.dueDate, today)} /> : null}
          {draft.priority !== "medium" ? <Chip icon="flag" label={PRIORITY_LABELS[draft.priority as TaskPriority]} /> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, gap: spacing.xs },
  inputRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  input: { flex: 1, fontSize: 16, minHeight: 44 },
  send: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", gap: spacing.sm, paddingBottom: spacing.sm },
});
