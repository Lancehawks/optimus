import { useAuth } from "@/auth/AuthProvider";
import { EmptyState, Screen } from "@/components/ui";
import { displayName } from "@/lib/api";

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

// Phase 2: day plan, routines and today's tasks and events.
export default function Today() {
  const { user } = useAuth();
  const name = displayName(user).split(" ")[0];
  return (
    <Screen title={name ? `${greeting()}, ${name}` : greeting()}>
      <EmptyState title="Today" message="Your day plan, routines, tasks and events will appear here." />
    </Screen>
  );
}
