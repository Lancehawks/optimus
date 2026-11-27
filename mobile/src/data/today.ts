import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, withQuery } from "@/lib/api";
import { addDateDays, rangeBounds, todayKey, weekStartKey } from "@/lib/time";
import type { Overview, RoutineSection } from "@/lib/types";

// Same request as the web dashboard (src/hooks/useDashboardOverview.js).
export function useOverview(timeZone: string) {
  const today = todayKey(timeZone);
  const weekStart = weekStartKey(today);
  const upcomingEnd = addDateDays(today, 8);
  const range = rangeBounds(today, 8, timeZone);
  return useQuery({
    queryKey: ["dashboard", "overview", today, timeZone],
    queryFn: async () =>
      (
        await api<{ overview: Overview }>(
          withQuery("/dashboard/overview", {
            today,
            week_start: weekStart,
            week_end: addDateDays(weekStart, 7),
            upcoming_end: upcomingEnd,
            range_start: range.start.toISOString(),
            range_end: range.end.toISOString(),
            time_zone: timeZone,
          })
        )
      ).overview,
  });
}

type RoutineData = { sections: RoutineSection[]; todayLogs: Record<string, unknown> };
const ROUTINES_KEY = ["checklist", "sections"];

export function useRoutines() {
  return useQuery({
    queryKey: ROUTINES_KEY,
    queryFn: () => api<RoutineData>("/checklist/sections"),
  });
}

export function useToggleRoutine() {
  const queryClient = useQueryClient();
  return useMutation({
    // The server logs the item for today in the member's time zone.
    mutationFn: ({ itemId, completed }: { itemId: string; completed: boolean }) =>
      api("/checklist/log", { method: "POST", body: { item_id: itemId, completed } }),
    onMutate: async ({ itemId, completed }) => {
      await queryClient.cancelQueries({ queryKey: ROUTINES_KEY });
      const previous = queryClient.getQueryData<RoutineData>(ROUTINES_KEY);
      queryClient.setQueryData<RoutineData>(ROUTINES_KEY, (data) => {
        if (!data) return data;
        const todayLogs = { ...data.todayLogs };
        if (completed) todayLogs[itemId] = true;
        else delete todayLogs[itemId];
        return { ...data, todayLogs };
      });
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(ROUTINES_KEY, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ROUTINES_KEY }),
  });
}
