import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, withQuery } from "@/lib/api";
import type { CalendarEvent, EventStatus } from "@/lib/types";

export type EventInput = {
  title?: string;
  description?: string | null;
  location?: string | null;
  start_time?: string;
  end_time?: string;
  all_day?: boolean;
  recurrence_rule?: string | null;
  status?: EventStatus;
  projectId?: string | null;
  task_ids?: string[];
  event_color?: string;
  event_type?: "event" | "focus" | "time_block";
};

// Events (recurring ones expanded) overlapping [start, end). The server
// allows at most 90 days per request.
export function useEvents(start: Date, end: Date) {
  return useQuery({
    queryKey: ["events", "range", start.toISOString(), end.toISOString()],
    queryFn: async () =>
      (await api<{ events: CalendarEvent[] }>(withQuery("/events", { start: start.toISOString(), end: end.toISOString() }))).events,
    placeholderData: (previous) => previous,
  });
}

export function useEvent(id: string | undefined) {
  return useQuery({
    queryKey: ["events", "detail", id],
    enabled: Boolean(id),
    queryFn: async () => (await api<{ event: CalendarEvent }>(`/events/${encodeURIComponent(id!)}`)).event,
  });
}

export function useEventMutations() {
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["events"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["task"] }),
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
    ]);

  const create = useMutation({
    mutationFn: async (input: EventInput & { title: string; start_time: string; end_time: string }) =>
      (await api<{ event: CalendarEvent }>("/events", { method: "POST", body: input })).event,
    onSuccess: refresh,
  });

  // A recurring occurrence's id names the occurrence; a status-only change
  // to it applies to that occurrence alone.
  const update = useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: EventInput }) =>
      (await api<{ event: CalendarEvent }>(`/events/${encodeURIComponent(id)}`, { method: "PUT", body: changes })).event,
    onSuccess: (event, { id }) => {
      queryClient.setQueryData(["events", "detail", id], (current: CalendarEvent | undefined) => (current ? { ...current, ...event } : event));
      return refresh();
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/events/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: refresh,
  });

  return { create, update, remove };
}

export type GoogleStatus = { connected: boolean; email: string | null; lastSyncedAt?: string | null };

export function useGoogleStatus() {
  return useQuery({
    queryKey: ["google", "status"],
    queryFn: () => api<GoogleStatus>("/google/status"),
  });
}
