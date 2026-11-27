import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, withQuery } from "@/lib/api";
import type { Note, Notebook, Pagination } from "@/lib/types";

export function useNotebooks() {
  return useQuery({
    queryKey: ["notebooks"],
    queryFn: async () => (await api<{ notebooks: Notebook[] }>("/notebooks")).notebooks,
  });
}

export type NoteFilters = { notebookId?: string; search?: string; pinned?: boolean };

export function useNoteList(filters: NoteFilters) {
  return useInfiniteQuery({
    queryKey: ["notes", "list", filters],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<{ notes: Note[]; pagination: Pagination }>(
        withQuery("/notes", {
          notebook_id: filters.notebookId,
          search: filters.search?.trim(),
          is_pinned: filters.pinned ? "true" : undefined,
          limit: 30,
          cursor: pageParam,
        })
      ),
    getNextPageParam: (page) => (page.pagination.hasMore ? page.pagination.nextCursor : null),
  });
}

export function useNote(id: string | undefined) {
  return useQuery({
    queryKey: ["note", id],
    enabled: Boolean(id),
    // The editor keeps its own copy once open; never refetch underneath it.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: async () => (await api<{ note: Note }>(`/notes/${id}`)).note,
  });
}

export type NoteSave = {
  title?: string;
  content?: string;
  contentBlocks?: unknown[];
  baseRevision?: number;
  snapshot?: boolean;
  isPinned?: boolean;
  notebookId?: string | null;
};

export function saveNote(id: string, changes: NoteSave) {
  return api<{ note: Note }>(`/notes/${id}`, { method: "PUT", body: changes }).then((data) => data.note);
}

export function useNoteMutations() {
  const queryClient = useQueryClient();
  const refreshLists = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["notes"] }),
      queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
    ]);

  const create = useMutation({
    mutationFn: async (input: { title: string; notebookId?: string | null }) =>
      (await api<{ note: Note }>("/notes", { method: "POST", body: { title: input.title, content: "", notebookId: input.notebookId ?? null } })).note,
    onSuccess: (note) => {
      queryClient.setQueryData(["note", note.id], note);
      return refreshLists();
    },
  });

  const update = useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: NoteSave }) => saveNote(id, changes),
    onSuccess: (note) => {
      queryClient.setQueryData(["note", note.id], note);
      return refreshLists();
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/notes/${id}`, { method: "DELETE" }),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: ["note", id] });
      return refreshLists();
    },
  });

  return { create, update, remove, refreshLists };
}

// A short plain-text preview of a note's HTML.
export function notePreview(html: string | null | undefined, length = 140) {
  const text = String(html || "")
    .replace(/<(br|\/p|\/li|\/h[1-6]|\/div)>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}
