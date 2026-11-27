import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { router, Stack } from "expo-router";
import { Button, Chip, ChipRow, EmptyState, ErrorState, Loading } from "@/components/ui";
import { invitationStatus, isReminder, notificationHeadline, useNotificationList, useNotificationMutations } from "@/data/notifications";
import { formatRelativeTime } from "@/lib/time";
import { radius, spacing, useTheme } from "@/lib/theme";
import type { AppNotification } from "@/lib/types";
import { routeForPush } from "@/push/push";

function pendingInvitation(notification: AppNotification) {
  return notification.type === "project_invitation" && invitationStatus(notification) === "pending";
}

function NotificationCard({ notification }: { notification: AppNotification }) {
  const theme = useTheme();
  const { markRead, respond } = useNotificationMutations();
  const unread = !notification.read_at;
  const pending = pendingInvitation(notification);
  const status = notification.type === "project_invitation" ? invitationStatus(notification) : null;
  const icon = isReminder(notification) ? "bell" : notification.type.startsWith("project_invitation") ? "users" : "info";

  const open = () => {
    if (unread && !pending) markRead.mutate([notification.id]);
    router.push(routeForPush({ type: notification.type, href: notification.metadata?.href, entityType: notification.entity_type }) as never);
  };

  const answer = (action: "accept" | "decline") => {
    const invitationId = notification.invitation?.id || notification.metadata?.invitation_id || notification.entity_id;
    if (!invitationId) return;
    respond.mutate(
      { invitationId, action },
      {
        onSuccess: () => {
          if (action === "accept") Alert.alert("Joined", `You're now a member of ${notification.project?.name ?? "the project"}.`);
        },
        onError: (error) => Alert.alert("Couldn't respond", error.message),
      }
    );
  };

  return (
    <Pressable
      onPress={pending ? undefined : open}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.pressed : theme.surface, borderColor: unread ? theme.accent : theme.border }]}
    >
      <View style={styles.cardRow}>
        <View style={[styles.icon, { backgroundColor: theme.accentSoft }]}>
          <Feather name={icon} size={15} color={theme.accent} />
        </View>
        <View style={styles.cardText}>
          <Text style={[styles.headline, { color: theme.heading }]}>
            {notificationHeadline(notification)}
          </Text>
          {notification.project ? <Text style={[styles.detail, { color: theme.body }]}>{notification.project.name}</Text> : null}
          {notification.body && isReminder(notification) ? <Text style={[styles.detail, { color: theme.body }]}>{notification.body}</Text> : null}
          <Text style={[styles.meta, { color: theme.muted }]}>
            {formatRelativeTime(notification.created_at)}
            {status && status !== "pending" ? ` · ${status === "accepted" ? "Accepted" : "Declined"}` : ""}
          </Text>
        </View>
      </View>
      {pending ? (
        <View style={styles.actions}>
          <View style={styles.action}><Button label="Accept" onPress={() => answer("accept")} loading={respond.isPending && respond.variables?.action === "accept"} /></View>
          <View style={styles.action}><Button label="Decline" variant="secondary" onPress={() => answer("decline")} loading={respond.isPending && respond.variables?.action === "decline"} /></View>
        </View>
      ) : null}
    </Pressable>
  );
}

export default function Notifications() {
  const theme = useTheme();
  const [status, setStatus] = useState<"unread" | "all">("all");
  const list = useNotificationList(status);
  const { markRead } = useNotificationMutations();
  const notifications = useMemo(() => list.data?.pages.flatMap((page) => page.notifications) ?? [], [list.data]);
  const unreadCount = list.data?.pages[0]?.unreadCount ?? 0;
  const markedOnView = useRef(new Set<string>());

  // Seen is read, as on the web, when that preference is on. Invitations stay
  // unread until answered.
  const markOnView = (list.data?.pages[0] as { preferences?: { markReadOnView?: boolean } } | undefined)?.preferences?.markReadOnView ?? true;
  useEffect(() => {
    if (!markOnView) return;
    const ids = notifications
      .filter((item) => !item.read_at && !pendingInvitation(item) && !markedOnView.current.has(item.id))
      .map((item) => item.id);
    if (!ids.length) return;
    ids.forEach((id) => markedOnView.current.add(id));
    const timer = setTimeout(() => markRead.mutate(ids), 1500);
    return () => clearTimeout(timer);
  }, [notifications, markOnView]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <Stack.Screen options={{ title: unreadCount ? `Notifications (${unreadCount})` : "Notifications" }} />
      <FlatList
        data={notifications}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <ChipRow>
            <Chip label="All" selected={status === "all"} onPress={() => setStatus("all")} />
            <Chip label="Unread" selected={status === "unread"} onPress={() => setStatus("unread")} />
          </ChipRow>
        }
        renderItem={({ item }) => <NotificationCard notification={item} />}
        ListEmptyComponent={
          list.isLoading ? (
            <Loading />
          ) : list.error ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState title={status === "unread" ? "All caught up" : "No notifications yet"} message="Reminders, your morning agenda and project invitations show up here." />
          )
        }
        ListFooterComponent={list.isFetchingNextPage ? <Loading /> : undefined}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) list.fetchNextPage();
        }}
        refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => void list.refetch()} colors={[theme.accent]} tintColor={theme.accent} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing.xxl },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.md },
  cardRow: { flexDirection: "row", gap: spacing.md },
  icon: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  cardText: { flex: 1, gap: 3 },
  headline: { fontSize: 15, fontWeight: "500", lineHeight: 20 },
  detail: { fontSize: 13, lineHeight: 18 },
  meta: { fontSize: 12 },
  actions: { flexDirection: "row", gap: spacing.sm },
  action: { flex: 1 },
});
