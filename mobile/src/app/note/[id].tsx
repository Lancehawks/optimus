import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, Text, TextInput, useColorScheme, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams, usePreventRemove } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import NoteEditor, { type NoteEditorChange, type NoteEditorRef } from "@/components/notes/NoteEditor";
import { OptionSheet } from "@/components/OptionSheet";
import { ErrorState, IconButton, Loading } from "@/components/ui";
import { useAuth } from "@/auth/AuthProvider";
import { saveNote, useNote, useNoteMutations, type NoteSave } from "@/data/notes";
import { ApiError } from "@/lib/api";
import { formatRelativeTime } from "@/lib/time";
import { spacing, useTheme } from "@/lib/theme";
import type { Note } from "@/lib/types";

type SaveState = "idle" | "saving" | "saved" | "failed";
const TITLE_DELAY_MS = 800;
const LEAVE_WAIT_MS = 4000;

export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const note = useNote(id);
  if (note.isLoading) return <Loading />;
  if (!note.data) return <ErrorState error={note.error} onRetry={note.refetch} />;
  return <NoteBody key={note.data.id} id={note.data.id} initial={note.data} />;
}

function NoteBody({ id, initial }: { id: string; initial: Note }) {
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const note = useNote(id);
  const { update, remove } = useNoteMutations();

  const editorRef = useRef<NoteEditorRef>(null);
  const revision = useRef<number>(initial.revision);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const titleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editorDirty = useRef(false);
  const inFlight = useRef(0);
  const [unsaved, setUnsaved] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [title, setTitle] = useState(initial.title);
  const [editorKey, setEditorKey] = useState(0);
  // What the editor was seeded with: the note as opened, or the other side
  // of a conflict when the member takes it. Later saves never reload it.
  const [source, setSource] = useState<Note>(initial);
  const enqueueRef = useRef<(changes: NoteSave) => void>(() => {});
  const [menu, setMenu] = useState(false);
  const [forceLeave, setForceLeave] = useState(false);
  const leave = useRef<(() => void) | null>(null);

  const refreshUnsaved = useCallback(() => {
    setUnsaved(editorDirty.current || inFlight.current > 0 || titleTimer.current !== null);
  }, []);

  const takeTheirs = useCallback((latest: Note) => {
    queryClient.setQueryData(["note", latest.id], latest);
    revision.current = latest.revision;
    setSource(latest);
    setTitle(latest.title);
    setEditorKey((key) => key + 1);
  }, [queryClient]);

  // Saves run one after another so each carries the revision the last returned.
  const enqueueSave = useCallback((changes: NoteSave) => {
    inFlight.current += 1;
    refreshUnsaved();
    setSaveState("saving");
    queue.current = queue.current.then(async () => {
      try {
        const saved = await saveNote(id, { ...changes, baseRevision: revision.current });
        revision.current = saved.revision;
        queryClient.setQueryData(["note", id], saved);
        setSaveState("saved");
      } catch (error) {
        if (error instanceof ApiError && error.status === 409 && error.data?.note) {
          const latest = error.data.note as Note;
          setSaveState("failed");
          Alert.alert(
            "Edited somewhere else",
            `${latest.updated_by_name || "Someone"} changed this note since you opened it.`,
            [
              { text: "Use their version", onPress: () => takeTheirs(latest) },
              {
                text: "Keep mine",
                onPress: () => {
                  revision.current = latest.revision;
                  // The replaced version is kept in the note's history.
                  enqueueRef.current({ ...changes, snapshot: true });
                },
              },
            ]
          );
        } else {
          setSaveState("failed");
          Alert.alert("Couldn't save", error instanceof Error ? error.message : String(error));
        }
      } finally {
        inFlight.current -= 1;
        refreshUnsaved();
      }
    });
  }, [id, queryClient, refreshUnsaved, takeTheirs]);

  useEffect(() => {
    enqueueRef.current = enqueueSave;
  }, [enqueueSave]);

  const onDirty = useCallback(async () => {
    editorDirty.current = true;
    refreshUnsaved();
  }, [refreshUnsaved]);

  const onChange = useCallback(async (change: NoteEditorChange) => {
    editorDirty.current = false;
    enqueueSave({ content: change.content, contentBlocks: change.contentBlocks });
  }, [enqueueSave]);

  const saveTitle = useCallback((value: string) => {
    if (titleTimer.current) clearTimeout(titleTimer.current);
    titleTimer.current = null;
    refreshUnsaved();
    const next = value.trim();
    if (next && next !== note.data?.title) enqueueSave({ title: next });
  }, [enqueueSave, note.data?.title, refreshUnsaved]);

  const changeTitle = (value: string) => {
    setTitle(value);
    if (titleTimer.current) clearTimeout(titleTimer.current);
    titleTimer.current = setTimeout(() => saveTitle(value), TITLE_DELAY_MS);
    refreshUnsaved();
  };

  const onOpenMention = useCallback(async (kind: string, mentionId: string) => {
    if (kind === "task") router.push(`/task/${mentionId}`);
    else if (kind === "note") router.push(`/note/${mentionId}`);
    else Alert.alert("Projects are on the web", "Open the project in Optimus on the web for now.");
  }, []);

  // Leaving waits for edits still on their way to the server.
  usePreventRemove(unsaved && !forceLeave, ({ repeat }) => {
    leave.current = repeat;
    if (titleTimer.current) saveTitle(title);
    editorRef.current?.flush();
    setTimeout(() => {
      if (!leave.current) return;
      Alert.alert("Not saved yet", "Your latest changes haven't reached the server.", [
        { text: "Stay", style: "cancel", onPress: () => { leave.current = null; } },
        { text: "Leave anyway", style: "destructive", onPress: () => setForceLeave(true) },
      ]);
    }, LEAVE_WAIT_MS);
  });
  useEffect(() => {
    if ((!unsaved || forceLeave) && leave.current) {
      const repeat = leave.current;
      leave.current = null;
      repeat();
    }
  }, [unsaved, forceLeave]);

  // The lists show the latest title and preview once the note closes.
  useEffect(() => () => void queryClient.invalidateQueries({ queryKey: ["notes"] }), [queryClient]);

  const data = note.data ?? source;
  const editable = !user || data.user_id === user.id || Boolean(data.is_project_owner);
  const status = { idle: `Edited ${formatRelativeTime(data.updated_at)}`, saving: "Saving…", saved: "Saved", failed: "Not saved" }[saveState];

  const confirmDelete = () =>
    Alert.alert("Delete note?", `"${data.title}" will be deleted.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          setForceLeave(true);
          remove.mutate(data.id, { onSuccess: () => router.back(), onError: (error) => Alert.alert("Couldn't delete", error.message) });
        },
      },
    ]);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.canvas }]} edges={["bottom"]}>
      <Stack.Screen
        options={{
          title: data.project_name || data.notebook_name || "Note",
          headerRight: () => (editable ? <IconButton icon="more-vertical" label="Note options" onPress={() => setMenu(true)} /> : null),
        }}
      />
      <View style={styles.header}>
        <TextInput
          value={title}
          onChangeText={changeTitle}
          onBlur={() => saveTitle(title)}
          editable={editable}
          placeholder="Untitled"
          placeholderTextColor={theme.muted}
          maxLength={255}
          multiline
          submitBehavior="blurAndSubmit"
          style={[styles.title, { color: theme.heading }]}
        />
        <Text style={[styles.status, { color: saveState === "failed" ? theme.danger : theme.muted }]}>
          {editable ? status : "View only: only the note's author or the project owner can edit it"}
        </Text>
      </View>
      <View style={styles.editor}>
        <NoteEditor
          key={editorKey}
          ref={editorRef}
          initialBlocks={Array.isArray(source.content_blocks) ? source.content_blocks : null}
          initialHtml={source.content || ""}
          dark={dark}
          editable={editable}
          onDirty={onDirty}
          onChange={onChange}
          onOpenMention={onOpenMention}
          dom={{ style: { flex: 1, backgroundColor: "transparent" } }}
        />
      </View>
      <OptionSheet
        visible={menu}
        title="Note"
        options={[
          { value: "pin", label: data.is_pinned ? "Unpin" : "Pin to the top" },
          { value: "delete", label: "Delete note" },
        ]}
        onSelect={(choice) => {
          if (choice === "pin") update.mutate({ id: data.id, changes: { isPinned: !data.is_pinned } });
          else confirmDelete();
        }}
        onClose={() => setMenu(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: 2 },
  title: { fontSize: 24, fontWeight: "600", padding: 0 },
  status: { fontSize: 12 },
  editor: { flex: 1, marginTop: spacing.sm },
});
