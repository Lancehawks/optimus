// Types shown in the notification center. Other types (such as push tests)
// exist only to be delivered as pushes.
export const VISIBLE_NOTIFICATION_TYPES = [
  "project_invitation",
  "project_invitation_accepted",
  "event_reminder",
  "daily_agenda",
];

export function notificationPreferenceSqlClause(alias) {
  const prefix = alias ? `${alias}.` : "";
  const types = VISIBLE_NOTIFICATION_TYPES.map((type) => `'${type}'`).join(", ");
  return `AND ${prefix}type IN (${types})`;
}

export function normalizeNotificationStatus(status) {
  return ["all", "read", "unread"].includes(status) ? status : "all";
}

export function normalizeNotificationLimit(limit, fallback = 50) {
  return Math.min(Math.max(Number(limit) || fallback, 1), 100);
}
