import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, withQuery } from "@/lib/api";
import type { Pagination, Task, TaskDetail, TaskPriority, TaskStatus } from "@/lib/types";

export type TaskFilters = {
  // "open" is every unfinished task.
  status?: TaskStatus | "open";
  priority?: TaskPriority;
  projectId?: string;
  search?: string;
  sort?: "due_date" | "priority" | "position" | "created_at";
};

export type TaskInput = {
  title?: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string | null;
  projectId?: string | null;
  estimatedMinutes?: number | null;
};

// Anything a task change can show up in.
export function invalidateTaskViews(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["tasks"] }),
    queryClient.invalidateQueries({ queryKey: ["task"] }),
    queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    queryClient.invalidateQueries({ queryKey: ["events"] }),
  ]);
}

export function useTaskList(filters: TaskFilters) {
  return useInfiniteQuery({
    queryKey: ["tasks", "list", filters],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<{ tasks: Task[]; pagination: Pagination }>(
        withQuery("/tasks", {
          status: filters.status,
          priority: filters.priority,
          project_id: filters.projectId,
          search: filters.search?.trim(),
          sort: filters.sort ?? "due_date",
          // Newest first when sorting by creation (the Done list).
          order: filters.sort === "created_at" ? "desc" : "asc",
          limit: 50,
          cursor: pageParam,
        })
      ),
    getNextPageParam: (page) => (page.pagination.hasMore ? page.pagination.nextCursor : null),
  });
}

export function useTask(id: string | undefined) {
  return useQuery({
    queryKey: ["task", id],
    enabled: Boolean(id),
    queryFn: async () => (await api<{ task: TaskDetail }>(`/tasks/${id}`)).task,
  });
}

export function useTaskMutations() {
  const queryClient = useQueryClient();
  const refresh = () => invalidateTaskViews(queryClient);

  const create = useMutation({
    mutationFn: async (input: TaskInput & { title: string }) =>
      (await api<{ task: Task }>("/tasks", { method: "POST", body: input })).task,
    onSuccess: refresh,
  });

  const update = useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: TaskInput }) =>
      (await api<{ task: Task }>(`/tasks/${id}`, { method: "PUT", body: changes })).task,
    // Ticking a task off shows at once; the lists refetch afterwards.
    onMutate: async ({ id, changes }) => {
      queryClient.setQueryData<TaskDetail>(["task", id], (task) => (task ? { ...task, ...toRow(changes) } : task));
      queryClient.setQueriesData<{ pages: { tasks: Task[] }[] }>({ queryKey: ["tasks", "list"] }, (data) =>
        data
          ? { ...data, pages: data.pages.map((page) => ({ ...page, tasks: page.tasks.map((task) => (task.id === id ? { ...task, ...toRow(changes) } : task)) })) }
          : data
      );
    },
    onSettled: refresh,
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/tasks/${id}`, { method: "DELETE" }),
    onSuccess: refresh,
  });

  const addSubtask = useMutation({
    mutationFn: ({ taskId, title }: { taskId: string; title: string }) =>
      api(`/tasks/${taskId}/subtasks`, { method: "POST", body: { title } }),
    onSettled: refresh,
  });

  const updateSubtask = useMutation({
    mutationFn: ({ taskId, subtaskId, changes }: { taskId: string; subtaskId: string; changes: { title?: string; status?: TaskStatus } }) =>
      api(`/tasks/${taskId}/subtasks`, { method: "PUT", body: { subtaskId, ...changes } }),
    onMutate: ({ taskId, subtaskId, changes }) => {
      queryClient.setQueryData<TaskDetail>(["task", taskId], (task) =>
        task ? { ...task, subtasks: task.subtasks.map((subtask) => (subtask.id === subtaskId ? { ...subtask, ...changes } : subtask)) } : task
      );
    },
    onSettled: refresh,
  });

  const deleteSubtask = useMutation({
    mutationFn: ({ taskId, subtaskId }: { taskId: string; subtaskId: string }) =>
      api(`/tasks/${taskId}/subtasks`, { method: "DELETE", body: { subtaskId } }),
    onSettled: refresh,
  });

  return { create, update, remove, addSubtask, updateSubtask, deleteSubtask };
}

// The camelCase request fields as the snake_case columns a cached row has.
function toRow(changes: TaskInput): Partial<Task> {
  const row: Partial<Task> = {};
  if (changes.title !== undefined) row.title = changes.title;
  if (changes.description !== undefined) row.description = changes.description;
  if (changes.status !== undefined) row.status = changes.status;
  if (changes.priority !== undefined) row.priority = changes.priority;
  if (changes.dueDate !== undefined) row.due_date = changes.dueDate;
  if (changes.projectId !== undefined) row.project_id = changes.projectId;
  if (changes.estimatedMinutes !== undefined) row.estimated_minutes = changes.estimatedMinutes;
  return row;
}

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  on_hold: "On hold",
  done: "Done",
};

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
};
