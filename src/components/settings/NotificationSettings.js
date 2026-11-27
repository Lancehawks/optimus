"use client";

import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Share, SquarePlus } from "lucide-react";
import { Button, Input, Select, Spinner, Toggle, useToast } from "@/components/ui";
import { notificationService } from "@/services/api";
import { normalizeNotificationPreferences, REMINDER_LEAD_OPTIONS } from "@/lib/notificationPreferences";
import {
  disableWebPush,
  enableWebPush,
  getWebPushState,
  sendTestPush,
} from "@/lib/webPushClient";

// Shared with the notification center, so both always show the same values.
const PREFERENCES_KEY = ["notifications", "preferences"];

const LEAD_LABELS = { 0: "At start time", 60: "1 hour before" };
const leadOptions = REMINDER_LEAD_OPTIONS.map((minutes) => ({
  value: String(minutes),
  label: LEAD_LABELS[minutes] || `${minutes} minutes before`,
}));

function Row({ title, description, children }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <p className="text-sm text-heading">{title}</p>
        {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function DevicePush() {
  const { addToast } = useToast();
  const [state, setState] = useState("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getWebPushState()
      .then((result) => active && setState(result.state))
      .catch(() => active && setState("error"));
    return () => {
      active = false;
    };
  }, []);

  const run = async (action) => {
    setBusy(true);
    try {
      const result = await action();
      setState(result.state);
      if (result.state === "denied") {
        addToast({ message: "Notifications are blocked for Optimus in this browser's settings.", type: "error" });
      }
    } catch (error) {
      addToast({ message: error.message || "Could not change push notifications", type: "error" });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      const { devices } = await sendTestPush();
      const sent = devices.filter((device) => device.status === "sent" || device.status === "delivered").length;
      addToast({
        message: devices.length === 0
          ? "No devices are set up for push yet."
          : `Test sent to ${sent} of ${devices.length} ${devices.length === 1 ? "device" : "devices"}.`,
        type: sent > 0 ? "success" : "error",
      });
    } catch (error) {
      addToast({ message: error.message || "Could not send a test", type: "error" });
    } finally {
      setBusy(false);
    }
  };

  if (state === "loading") {
    return <Row title="Push on this device"><Spinner size="sm" /></Row>;
  }

  if (state === "install-required") {
    return (
      <div className="px-4 py-3">
        <p className="text-sm text-heading">Push on this iPhone</p>
        <p className="mt-1 text-xs leading-5 text-muted">
          iPhone only allows notifications for apps on the home screen. In Safari, tap{" "}
          <Share className="inline h-3.5 w-3.5 align-[-2px]" aria-label="Share" /> then{" "}
          <span className="whitespace-nowrap">
            <SquarePlus className="inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" /> Add to Home Screen
          </span>
          , open Optimus from there, sign in and return to this page.
        </p>
      </div>
    );
  }

  const messages = {
    unsupported: "This browser can't receive push notifications.",
    denied: "Notifications are blocked for Optimus. Allow them in your browser or system settings, then reload.",
    "not-configured": "Push isn't set up on the server yet (missing VAPID keys).",
    error: "Couldn't check push status. Reload to try again.",
  };
  if (messages[state]) {
    return <Row title="Push on this device" description={messages[state]} />;
  }

  return (
    <Row
      title="Push on this device"
      description={state === "on" ? "Reminders and updates arrive here even when Optimus is closed." : "Get reminders on this device even when Optimus is closed."}
    >
      <div className="flex items-center gap-2">
        {state === "on" && (
          <Button size="sm" variant="ghost" onClick={test} disabled={busy}>Send test</Button>
        )}
        <Button
          size="sm"
          variant={state === "on" ? "secondary" : "primary"}
          isLoading={busy}
          onClick={() => run(state === "on" ? disableWebPush : enableWebPush)}
        >
          {state === "on" ? "Turn off" : "Turn on"}
        </Button>
      </div>
    </Row>
  );
}

export default function NotificationSettings() {
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(null);
  const { data: preferences } = useQuery({
    queryKey: PREFERENCES_KEY,
    queryFn: async () => normalizeNotificationPreferences((await notificationService.getPreferences()).preferences),
  });

  const update = useCallback(async (key, value) => {
    const previous = queryClient.getQueryData(PREFERENCES_KEY);
    queryClient.setQueryData(PREFERENCES_KEY, { ...previous, [key]: value });
    setSaving(key);
    try {
      // Only the changed setting is sent; the server merges it.
      const data = await notificationService.updatePreferences({ [key]: value });
      queryClient.setQueryData(PREFERENCES_KEY, normalizeNotificationPreferences(data.preferences));
    } catch (error) {
      queryClient.setQueryData(PREFERENCES_KEY, previous);
      addToast({ message: error.message || "Could not save", type: "error" });
    } finally {
      setSaving(null);
    }
  }, [addToast, queryClient]);

  if (!preferences) {
    return <div className="flex justify-center py-6"><Spinner size="sm" /></div>;
  }

  return (
    <div className="divide-y divide-border rounded-lg border border-border">
      <DevicePush />
      <Row title="Event reminders" description="Before meetings, focus blocks and scheduled tasks.">
        <div className="flex items-center gap-3">
          {preferences.eventReminders && (
            <Select
              aria-label="When to remind"
              value={String(preferences.reminderLeadMinutes)}
              options={leadOptions}
              onChange={(event) => update("reminderLeadMinutes", Number(event.target.value))}
              disabled={!!saving}
            />
          )}
          <Toggle
            checked={preferences.eventReminders}
            onChange={(checked) => update("eventReminders", checked)}
            disabled={!!saving}
            size="sm"
          />
        </div>
      </Row>
      <Row title="Morning agenda" description="Tasks due today, overdue work and the day's events.">
        <div className="flex items-center gap-3">
          {preferences.dailyAgenda && (
            <Input
              type="time"
              aria-label="Agenda time"
              value={preferences.dailyAgendaTime}
              onChange={(event) => {
                if (/^\d{2}:\d{2}$/.test(event.target.value)) update("dailyAgendaTime", event.target.value);
              }}
              disabled={!!saving}
              className="w-28"
            />
          )}
          <Toggle
            checked={preferences.dailyAgenda}
            onChange={(checked) => update("dailyAgenda", checked)}
            disabled={!!saving}
            size="sm"
          />
        </div>
      </Row>
      <Row title="Project invitations" description="Push when someone invites you or accepts your invitation.">
        <Toggle
          checked={preferences.collaborationPush}
          onChange={(checked) => update("collaborationPush", checked)}
          disabled={!!saving}
          size="sm"
        />
      </Row>
      <Row title="Show details on the lock screen" description="When off, pushes only say that something arrived.">
        <Toggle
          checked={preferences.showPreviews}
          onChange={(checked) => update("showPreviews", checked)}
          disabled={!!saving}
          size="sm"
        />
      </Row>
      <Row title="Play a sound">
        <Toggle
          checked={preferences.soundEnabled}
          onChange={(checked) => update("soundEnabled", checked)}
          disabled={!!saving}
          size="sm"
        />
      </Row>
    </div>
  );
}
