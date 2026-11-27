import { useDeferredValue, useMemo, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, TextInput, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { QuickCapture } from "@/components/QuickCapture";
import { TaskRow } from "@/components/TaskRow";
import { Chip, ChipRow, EmptyState, ErrorState, IconButton, Loading, Screen } from "@/components/ui";
import { useProjects } from "@/data/projects";
import { useTaskList, useTaskMutations, type TaskFilters } from "@/data/tasks";
import { todayKey, useTimeZone } from "@/lib/time";
import { radius, spacing, useTheme } from "@/lib/theme";
import type { Task } from "@/lib/types";

const STATUS_FILTERS: { value: NonNullable<TaskFilters["status"]>; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "on_hold", label: "On hold" },
  { value: "done", label: "Done" },
];

const PERSONAL = "none";

export default function Tasks() {
  const theme = useTheme();
  const timeZone = useTimeZone();
  const today = todayKey(timeZone);
  const [status, setStatus] = useState<NonNullable<TaskFilters["status"]>>("open");
  const [projectId, setProjectId] = useState<string | undefined>();
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const projects = useProjects();
  const { update } = useTaskMutations();

  const filters = useMemo<TaskFilters>(
    () => ({ status, projectId, search: deferredSearch || undefined, sort: status === "done" ? "created_at" : "due_date" }),
    [status, projectId, deferredSearch]
  );
  const list = useTaskList(filters);
  const tasks = useMemo(() => list.data?.pages.flatMap((page) => page.tasks) ?? [], [list.data]);
  const project = projects.data?.find((item) => item.id === projectId);

  const toggle = (task: Pick<Task, "id">, done: boolean) => update.mutate({ id: task.id, changes: { status: done ? "done" : "todo" } });

  const header = (
    <View style={styles.header}>
      {searching ? (
        <View style={[styles.search, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Feather name="search" size={16} color={theme.muted} />
          <TextInput
            autoFocus
            value={search}
            onChangeText={setSearch}
            placeholder="Search tasks"
            placeholderTextColor={theme.muted}
            style={[styles.searchInput, { color: theme.heading }]}
            returnKeyType="search"
          />
        </View>
      ) : (
        <QuickCapture timeZone={timeZone} projectId={projectId && projectId !== PERSONAL ? projectId : undefined} projectName={project?.name} />
      )}
      <ChipRow>
        {STATUS_FILTERS.map((filter) => (
          <Chip key={filter.value} label={filter.label} selected={status === filter.value} onPress={() => setStatus(filter.value)} />
        ))}
      </ChipRow>
      <ChipRow>
        <Chip label="Everything" selected={!projectId} onPress={() => setProjectId(undefined)} />
        <Chip label="Personal" selected={projectId === PERSONAL} onPress={() => setProjectId(PERSONAL)} />
        {(projects.data ?? []).map((item) => (
          <Chip key={item.id} label={item.name} selected={projectId === item.id} onPress={() => setProjectId(item.id)} />
        ))}
      </ChipRow>
    </View>
  );

  const count = list.data?.pages[0]?.pagination.filteredCount;

  return (
    <Screen
      title="Tasks"
      subtitle={count !== undefined ? `${count} ${status === "done" ? "done" : status === "open" ? "open" : "tasks"}` : undefined}
      scroll={false}
      actions={
        <IconButton
          icon={searching ? "x" : "search"}
          label={searching ? "Close search" : "Search"}
          onPress={() => {
            setSearching((value) => !value);
            setSearch("");
          }}
        />
      }
    >
      <FlatList
        style={styles.list}
        data={tasks}
        keyExtractor={(task) => task.id}
        ListHeaderComponent={header}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.listContent}
        renderItem={({ item, index }) => (
          <View
            style={[
              styles.rowWrap,
              { backgroundColor: theme.surface, borderColor: theme.border },
              index === 0 && styles.first,
              index === tasks.length - 1 && styles.lastRow,
            ]}
          >
            <TaskRow task={item} today={today} onToggle={toggle} last={index === tasks.length - 1} />
          </View>
        )}
        ListEmptyComponent={
          list.isLoading ? (
            <Loading />
          ) : list.error ? (
            <ErrorState error={list.error} onRetry={list.refetch} />
          ) : (
            <EmptyState
              title={search ? "No matches" : status === "done" ? "Nothing finished yet" : "All clear"}
              message={search ? "Try other words." : "Add a task above. Dates and priority in the text are picked up."}
            />
          )
        }
        ListFooterComponent={list.isFetchingNextPage ? <Loading /> : undefined}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) list.fetchNextPage();
        }}
        refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => void list.refetch()} colors={[theme.accent]} tintColor={theme.accent} />}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { marginHorizontal: -spacing.lg },
  listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  header: { gap: spacing.md, marginBottom: spacing.md },
  search: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, paddingHorizontal: spacing.md },
  searchInput: { flex: 1, fontSize: 16, minHeight: 46 },
  rowWrap: { borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  first: { borderTopWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  lastRow: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
});
