import { useDeferredValue, useMemo, useState } from "react";
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { router } from "expo-router";
import { Chip, ChipRow, EmptyState, ErrorState, IconButton, Loading, Screen } from "@/components/ui";
import { notePreview, useNotebooks, useNoteList, useNoteMutations } from "@/data/notes";
import { formatRelativeTime } from "@/lib/time";
import { radius, spacing, useTheme } from "@/lib/theme";
import type { Note } from "@/lib/types";

const PINNED = "pinned";

function NoteCard({ note }: { note: Note }) {
  const theme = useTheme();
  const preview = notePreview(note.content);
  const place = note.project_name || note.notebook_name;
  return (
    <Pressable
      onPress={() => router.push(`/note/${note.id}`)}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.pressed : theme.surface, borderColor: theme.border }]}
    >
      <View style={styles.cardTitleRow}>
        {note.is_pinned ? <Feather name="bookmark" size={14} color={theme.accent} /> : null}
        <Text style={[styles.cardTitle, { color: theme.heading }]} numberOfLines={1}>{note.title || "Untitled"}</Text>
      </View>
      {preview ? <Text style={[styles.preview, { color: theme.body }]} numberOfLines={2}>{preview}</Text> : null}
      <Text style={[styles.meta, { color: theme.muted }]} numberOfLines={1}>
        {[formatRelativeTime(note.updated_at), place].filter(Boolean).join(" · ")}
      </Text>
    </Pressable>
  );
}

export default function Notes() {
  const theme = useTheme();
  const [filter, setFilter] = useState<string | undefined>();
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const notebooks = useNotebooks();
  const { create } = useNoteMutations();

  const filters = useMemo(
    () => ({
      notebookId: filter && filter !== PINNED ? filter : undefined,
      pinned: filter === PINNED,
      search: deferredSearch || undefined,
    }),
    [filter, deferredSearch]
  );
  const list = useNoteList(filters);
  const notes = useMemo(() => list.data?.pages.flatMap((page) => page.notes) ?? [], [list.data]);

  const newNote = () =>
    create.mutate(
      { title: "Untitled", notebookId: filters.notebookId ?? null },
      {
        onSuccess: (note) => router.push(`/note/${note.id}`),
        onError: (error) => Alert.alert("Couldn't create a note", error.message),
      }
    );

  return (
    <Screen
      title="Notes"
      scroll={false}
      actions={
        <>
          <IconButton
            icon={searching ? "x" : "search"}
            label={searching ? "Close search" : "Search notes"}
            onPress={() => {
              setSearching((value) => !value);
              setSearch("");
            }}
          />
          <IconButton icon="edit" label="New note" color={theme.accent} onPress={newNote} />
        </>
      }
    >
      {searching ? (
        <View style={[styles.search, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Feather name="search" size={16} color={theme.muted} />
          <TextInput
            autoFocus
            value={search}
            onChangeText={setSearch}
            placeholder="Search titles and text"
            placeholderTextColor={theme.muted}
            style={[styles.searchInput, { color: theme.heading }]}
            returnKeyType="search"
          />
        </View>
      ) : null}
      <ChipRow>
        <Chip label="All notes" selected={!filter} onPress={() => setFilter(undefined)} />
        <Chip icon="bookmark" label="Pinned" selected={filter === PINNED} onPress={() => setFilter(PINNED)} />
        {(notebooks.data ?? []).map((notebook) => (
          <Chip key={notebook.id} label={notebook.name} selected={filter === notebook.id} onPress={() => setFilter(notebook.id)} />
        ))}
      </ChipRow>
      <FlatList
        style={styles.list}
        contentContainerStyle={styles.listContent}
        data={notes}
        keyExtractor={(note) => note.id}
        renderItem={({ item }) => <NoteCard note={item} />}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          list.isLoading ? (
            <Loading />
          ) : list.error ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState title={search ? "No matches" : "No notes here"} message={search ? "Try other words." : "Tap the pencil to start one."} />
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
  listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },
  search: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, paddingHorizontal: spacing.md },
  searchInput: { flex: 1, fontSize: 16, minHeight: 46 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: spacing.lg, gap: 6 },
  cardTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  cardTitle: { flex: 1, fontSize: 16, fontWeight: "600" },
  preview: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 12 },
});
