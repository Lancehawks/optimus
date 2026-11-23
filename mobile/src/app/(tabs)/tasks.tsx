import { EmptyState, Screen } from "@/components/ui";

// Phase 2: task list, quick capture, subtasks and scheduling.
export default function Tasks() {
  return (
    <Screen title="Tasks">
      <EmptyState title="Tasks" message="Your tasks, quick capture and scheduling will appear here." />
    </Screen>
  );
}
