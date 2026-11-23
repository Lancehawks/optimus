"use client";

import { useEffect } from "react";
import { refreshWebPushRegistration } from "@/lib/webPushClient";

// On each app load, re-attach this browser's push subscription to the current
// session. Signing in again creates a new session, and a subscription bound to
// the old one would stop receiving pushes. Never prompts for permission.
export default function PushRegistrationRefresher() {
  useEffect(() => {
    const timer = setTimeout(() => {
      refreshWebPushRegistration().catch(() => {});
    }, 3000);
    return () => clearTimeout(timer);
  }, []);
  return null;
}
