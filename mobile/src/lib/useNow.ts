import { useEffect, useState } from "react";

// The current time, refreshed every `intervalMs` so time-based views (the
// "now" line, past items) keep up while a screen stays open.
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
