import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, withQuery } from "@/lib/api";
import type { AppNotification, Pagination } from "@/lib/types";

type NotificationPage = { notifications: AppNotification[]; unreadCount: number; pagination: Pagination };

export function useNotificationList(status: "unread" | "all") {
  return useInfiniteQuery({
    queryKey: ["notifications", "list", status],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<NotificationPage>(withQuery("/notifications", { status, limit: 30, cursor: pageParam })),
    getNextPageParam: (page) => (page.pagination.hasMore ? page.pagination.nextCursor : null),
  });
}

// The bell's count; refreshed every minute while the app is open.
export function useUnreadCount() {
  return useQuery({
    queryKey: ["notifications", "unread-count"],
    refetchInterval: 60_000,
    queryFn: async () => (await api<NotificationPage>(withQuery("/notifications", { status: "unread", limit: 1 }))).unreadCount,
  });
}

export function useNotificationMutations() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["notifications"] });

  const markRead = useMutation({
    mutationFn: (ids: string[]) => api("/notifications", { method: "PATCH", body: { ids } }),
    onSuccess: refresh,
  });

  const respond = useMutation({
    mutationFn: ({ invitationId, action }: { invitationId: string; action: "accept" | "decline" }) =>
      api(`/project-invitations/${invitationId}`, { method: "PATCH", body: { action } }),
    onSuccess: () =>
      Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ["projects"] }), queryClient.invalidateQueries({ queryKey: ["dashboard"] })]),
  });

  return { markRead, respond };
}

export function isReminder(notification: AppNotification) {
  return notification.type === "event_reminder" || notification.type === "daily_agenda";
}

export function invitationStatus(notification: AppNotification) {
  return notification.invitation?.status || notification.metadata?.status || "pending";
}

export function notificationHeadline(notification: AppNotification) {
  const person = notification.actor?.full_name || "Someone";
  if (isReminder(notification)) return notification.title || "Reminder";
  if (notification.type === "project_invitation") return `${person} invited you to collaborate`;
  return `${person} ${notification.title || ""}`.trim();
}
