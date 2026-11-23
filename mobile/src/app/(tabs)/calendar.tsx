import { useLocalSearchParams } from "expo-router";
import { EmptyState, Screen } from "@/components/ui";

// Phase 2: agenda, day and week views. Reminder pushes open this screen with
// ?date=YYYY-MM-DD.
export default function Calendar() {
  const { date } = useLocalSearchParams<{ date?: string }>();
  return (
    <Screen title="Calendar">
      <EmptyState
        title={date ? `Calendar · ${date}` : "Calendar"}
        message="Your agenda and Google Calendar events will appear here."
      />
    </Screen>
  );
}
