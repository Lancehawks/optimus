// Minutes before an event that its reminder is sent. 0 means "at start time".
export const REMINDER_LEAD_OPTIONS = [0, 5, 10, 15, 30, 60];

const AGENDA_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const DEFAULT_NOTIFICATION_PREFERENCES = {
  soundEnabled: true,
  markReadOnView: true,
  // Reminders and pushes.
  eventReminders: true,
  reminderLeadMinutes: 10,
  dailyAgenda: true,
  dailyAgendaTime: "08:00",
  collaborationPush: true,
  // When off, lock-screen pushes say only that something arrived.
  showPreviews: true,
};

export function normalizeNotificationPreferences(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  const lead = Number(source.reminderLeadMinutes);
  const agendaTime = typeof source.dailyAgendaTime === "string" ? source.dailyAgendaTime.trim() : "";

  return {
    soundEnabled: source.soundEnabled !== false,
    markReadOnView: source.markReadOnView !== false,
    eventReminders: source.eventReminders !== false,
    reminderLeadMinutes: REMINDER_LEAD_OPTIONS.includes(lead)
      ? lead
      : DEFAULT_NOTIFICATION_PREFERENCES.reminderLeadMinutes,
    dailyAgenda: source.dailyAgenda !== false,
    dailyAgendaTime: AGENDA_TIME_PATTERN.test(agendaTime)
      ? agendaTime
      : DEFAULT_NOTIFICATION_PREFERENCES.dailyAgendaTime,
    collaborationPush: source.collaborationPush !== false,
    showPreviews: source.showPreviews !== false,
  };
}
