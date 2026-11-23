import { EmptyState, Screen } from "@/components/ui";

// Phase 2: notes list and the BlockNote editor (as an Expo DOM component, so
// notes stay identical to the web).
export default function Notes() {
  return (
    <Screen title="Notes">
      <EmptyState title="Notes" message="Your notebooks and notes will appear here." />
    </Screen>
  );
}
