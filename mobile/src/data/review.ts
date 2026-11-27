import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { api } from "@/lib/api";
import { todayKey } from "@/lib/time";
import { useNow } from "@/lib/useNow";
import type { DayPlanTemplateBlock } from "@/lib/types";

// The morning review, as on the web (src/components/dashboard/MorningReviewModal.js):
// Today offers it until it's done or dismissed for the day, and a snooze
// hides it for a while. A snoozed review also comes back as a notification.

const STORAGE_KEY = "optimus.morningReview";
const PROMPT_KEY = ["morning-review"];

type Stored = { dismissedDate?: string; snoozedUntil?: number; reminderId?: string };

export const SNOOZE_OPTIONS = [
  { value: 30 * 60 * 1000, label: "30 minutes" },
  { value: 60 * 60 * 1000, label: "1 hour" },
  { value: 2 * 60 * 60 * 1000, label: "2 hours" },
];

async function readStored(): Promise<Stored> {
  try {
    return JSON.parse((await SecureStore.getItemAsync(STORAGE_KEY)) || "{}") as Stored;
  } catch {
    return {};
  }
}

async function writeStored(value: Stored) {
  // If storage fails the prompt simply shows again, as on the web.
  await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(value)).catch(() => {});
}

async function cancelReminder(stored: Stored | undefined) {
  if (stored?.reminderId) await Notifications.cancelScheduledNotificationAsync(stored.reminderId).catch(() => {});
}

// A local notification for when the snooze ends. Only when notifications are
// already allowed: snoozing shouldn't ask for permission.
async function scheduleReminder(at: number) {
  const permission = await Notifications.getPermissionsAsync().catch(() => null);
  if (permission?.status !== "granted") return undefined;
  return Notifications.scheduleNotificationAsync({
    content: {
      title: "Plan your day",
      body: "Review today's schedule and tasks, then apply your day plan.",
      data: { type: "morning_review", href: "/review" },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: "reminders" },
  }).catch(() => undefined);
}

export function useReviewPrompt(timeZone: string) {
  const queryClient = useQueryClient();
  const now = useNow();
  const stored = useQuery({ queryKey: PROMPT_KEY, queryFn: readStored, staleTime: Infinity });
  const today = todayKey(timeZone, new Date(now));
  const value = stored.data;
  const visible = Boolean(value) && value?.dismissedDate !== today && !(value?.snoozedUntil && now < value.snoozedUntil);

  const save = async (next: Stored) => {
    await cancelReminder(queryClient.getQueryData<Stored>(PROMPT_KEY));
    queryClient.setQueryData(PROMPT_KEY, next);
    await writeStored(next);
  };

  return {
    visible,
    dismiss: () => save({ dismissedDate: todayKey(timeZone) }),
    snooze: async (ms: number) => {
      const snoozedUntil = Date.now() + ms;
      await cancelReminder(queryClient.getQueryData<Stored>(PROMPT_KEY));
      queryClient.setQueryData(PROMPT_KEY, { snoozedUntil });
      const reminderId = await scheduleReminder(snoozedUntil);
      const next = { snoozedUntil, reminderId };
      queryClient.setQueryData(PROMPT_KEY, next);
      await writeStored(next);
    },
  };
}

export function useDayPlanBlocks() {
  return useQuery({
    queryKey: ["day-plan", "blocks"],
    queryFn: async () => (await api<{ blocks: DayPlanTemplateBlock[] }>("/day-plan/blocks")).blocks,
  });
}

// null until the day's plan has been added or skipped.
export function useDayPlanStatus(date: string) {
  return useQuery({
    queryKey: ["day-plan", "status", date],
    queryFn: async () => (await api<{ status: "accepted" | "edited" | "rejected" | null }>(`/day-plan/status?date=${date}`)).status,
  });
}

export type PlannedBlock = { id?: string; title: string; start_time: string; end_time: string; color?: string | null };

export function useApplyDayPlan() {
  const queryClient = useQueryClient();
  return useMutation({
    // Applying again replaces the day's blocks, so a retry can't duplicate them.
    mutationFn: (body: { date: string; status: "accepted" | "edited" | "rejected"; blocks: PlannedBlock[] }) =>
      api<{ events: unknown[]; googleError?: string | null }>("/day-plan/apply", { method: "POST", body }),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["day-plan"] }),
        queryClient.invalidateQueries({ queryKey: ["events"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]),
  });
}
