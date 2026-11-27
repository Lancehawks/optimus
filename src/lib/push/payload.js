const TITLE_LIMIT = 100;
const BODY_LIMIT = 240;

function limited(value, maxLength) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

// Only same-origin paths are followed when a push is opened.
export function internalHref(value) {
  const href = typeof value === "string" ? value.trim().slice(0, 500) : "";
  return href.startsWith("/") && !href.startsWith("//") && !href.includes("\\") ? href : null;
}

function defaultHref(notification) {
  switch (notification.type) {
    case "event_reminder":
      return "/calendar";
    case "daily_agenda":
      return "/dashboard";
    case "project_invitation":
    case "project_invitation_accepted":
      return "/projects";
    default:
      return "/dashboard";
  }
}

function fullContent(notification) {
  const actor = notification.actor_name || "Someone";
  const project = notification.project_name || "a project";
  switch (notification.type) {
    case "project_invitation":
      return { title: "Project invitation", body: `${actor} invited you to ${project}` };
    case "project_invitation_accepted":
      return { title: "Invitation accepted", body: `${actor} joined ${project}` };
    case "push_test":
      return { title: "Optimus", body: "Push notifications are working on this device." };
    default:
      return {
        title: notification.title || "Optimus",
        body: notification.body || "",
      };
  }
}

function privateContent(notification) {
  switch (notification.type) {
    case "event_reminder":
      return { title: "Optimus", body: "You have an upcoming event" };
    case "daily_agenda":
      return { title: "Optimus", body: "Your plan for today is ready" };
    case "push_test":
      return fullContent(notification);
    default:
      return { title: "Optimus", body: "You have a new notification" };
  }
}

// What a lock screen shows for one notification row. Rows carry the
// notification's own columns plus `actor_name` and `project_name`.
export function buildPushContent(notification, { showPreviews = true } = {}) {
  const content = showPreviews ? fullContent(notification) : privateContent(notification);
  const data = {
    notificationId: String(notification.id),
    type: String(notification.type),
    href: internalHref(notification.metadata?.href) || defaultHref(notification),
  };
  if (notification.entity_type) data.entityType = String(notification.entity_type);
  if (notification.entity_id) data.entityId = String(notification.entity_id);

  return {
    title: limited(content.title, TITLE_LIMIT) || "Optimus",
    body: limited(content.body, BODY_LIMIT),
    data,
  };
}

// Android notification channels the app creates; reminders get their own so
// members can tune their sound separately from collaboration updates.
export function androidChannelFor(type) {
  return type === "event_reminder" || type === "daily_agenda" ? "reminders" : "updates";
}
