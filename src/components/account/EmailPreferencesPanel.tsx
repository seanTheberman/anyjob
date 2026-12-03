"use client";

import { useEffect, useState } from "react";

type Preferences = {
  message_emails: boolean;
  activity_digest_emails: boolean;
  marketing_emails: boolean;
  push_notifications: boolean;
};

const options = [
  { key: "message_emails", label: "New message emails", detail: "Email me when another AnyJob user sends a message." },
  { key: "activity_digest_emails", label: "Weekly activity summary", detail: "Send listing views, reach, and unread activity summaries." },
  { key: "marketing_emails", label: "Tips and promotional emails", detail: "Send marketplace tips, plan updates, and visibility offers." },
  { key: "push_notifications", label: "Mobile push notifications", detail: "Allow account and marketplace push alerts on registered devices." },
] as const;

export function EmailPreferencesPanel() {
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch("/api/notifications/preferences", { cache: "no-store", signal: AbortSignal.timeout(20_000) });
      const payload = await response.json();
      if (!response.ok || !payload.preferences) throw new Error("Preferences unavailable");
      setPreferences(payload.preferences);
    } catch {
      setMessage("Email preferences could not be loaded. Please retry.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []);

  const update = async (key: keyof Preferences, value: boolean) => {
    if (!preferences || saving) return;
    const next = { ...preferences, [key]: value };
    setPreferences(next);
    setSaving(true);
    setMessage("");
    const fieldNames = { message_emails: "messageEmails", activity_digest_emails: "activityDigestEmails", marketing_emails: "marketingEmails", push_notifications: "pushNotifications" };
    const payload = { [fieldNames[key]]: value };
    try {
      const response = await fetch("/api/notifications/preferences", {
        method: "PATCH",
        signal: AbortSignal.timeout(20_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error("Save failed");
      const result = await response.json();
      if (!result.preferences) throw new Error("Save result unavailable");
      setPreferences(result.preferences);
      setMessage("Preferences saved.");
    } catch {
      setPreferences(preferences);
      setMessage("Preferences could not be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p className="text-sm text-gray-500">Loading email preferences...</p>;
  if (!preferences) return <div role="alert" className="text-sm text-red-700">
    <p>{message}</p>
    <button type="button" onClick={() => void load()} className="mt-2 font-semibold underline">Retry</button>
  </div>;

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">
        Security, verification, payment, legal, and essential job emails remain enabled so your account can operate safely.
      </p>
      {options.map((option) => (
        <label key={option.key} className="flex items-start justify-between gap-4 rounded-lg border border-gray-200 bg-white p-3">
          <span>
            <span className="block text-sm font-semibold text-gray-900">{option.label}</span>
            <span className="mt-1 block text-xs leading-5 text-gray-500">{option.detail}</span>
          </span>
          <input
            type="checkbox"
            checked={preferences[option.key]}
            disabled={saving}
            onChange={(event) => void update(option.key, event.target.checked)}
            className="mt-1 h-5 w-5 shrink-0 rounded border-gray-300 text-red-600"
          />
        </label>
      ))}
      {message ? <p className="text-sm text-gray-600">{message}</p> : null}
    </div>
  );
}
