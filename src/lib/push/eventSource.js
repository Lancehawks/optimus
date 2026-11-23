import { applyOccurrenceStatuses } from "@/lib/eventOccurrenceStatus";
import {
  listNonRecurringEventsForRange,
  listRecurringEventMastersForRange,
} from "@/lib/events/eventRepository";
import { expandRecurrences } from "@/lib/recurrence";

// Events the member can see that overlap [rangeStart, rangeEnd), with
// recurrences expanded and per-occurrence statuses applied — the same set the
// calendar shows for that range.
export async function listVisibleEvents(userId, rangeStart, rangeEnd) {
  const [single, masters] = await Promise.all([
    listNonRecurringEventsForRange({ userId, rangeStart, rangeEnd }),
    listRecurringEventMastersForRange({ userId, rangeEnd }),
  ]);
  const events = [...single, ...expandRecurrences(masters, rangeStart, rangeEnd)];
  await applyOccurrenceStatuses(events);
  return events;
}
