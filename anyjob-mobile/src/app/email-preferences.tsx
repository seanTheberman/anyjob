import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Switch, Text, View } from "react-native";

import { api, jsonBody } from "@/lib/api";
import { useAppTheme } from "@/providers/theme-provider";
import { Button, Card, Header, Screen } from "@/components/ui";

type Preferences = {
  message_emails: boolean;
  activity_digest_emails: boolean;
  marketing_emails: boolean;
  push_notifications: boolean;
};

const rows = [
  { key: "message_emails", label: "New message emails", detail: "Email me for each new AnyJob message." },
  { key: "activity_digest_emails", label: "Weekly activity summary", detail: "Listing views, reach, and unread activity." },
  { key: "marketing_emails", label: "Tips and promotions", detail: "Plan updates, marketplace tips, and visibility offers." },
  { key: "push_notifications", label: "Mobile push notifications", detail: "Account and marketplace alerts on this device." },
] as const;

export default function EmailPreferencesScreen() {
  const { colors } = useAppTheme();
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void api<{ preferences: Preferences }>("/api/notifications/preferences")
      .then((payload) => setPreferences(payload.preferences))
      .catch((error) => setMessage(error instanceof Error ? error.message : "Preferences could not be loaded."));
  }, []);

  const save = async (next: Preferences) => {
    setPreferences(next);
    setSaving(true);
    setMessage("");
    try {
      const result = await api<{ preferences: Preferences }>("/api/notifications/preferences", {
        method: "PATCH",
        ...jsonBody({
          messageEmails: next.message_emails,
          activityDigestEmails: next.activity_digest_emails,
          marketingEmails: next.marketing_emails,
          pushNotifications: next.push_notifications,
        }),
      });
      setPreferences(result.preferences);
      setMessage("Preferences saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Preferences could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <Header title="Email preferences" subtitle="Choose non-essential AnyJob updates." />
      <Card>
        <Text style={[styles.notice, { color: colors.muted }]}>Security, verification, payment, legal, and active-job emails remain enabled.</Text>
      </Card>
      {!preferences ? (
        <ActivityIndicator color={colors.brand} style={styles.loader} />
      ) : (
        <Card>
          {rows.map((row, index) => (
            <View key={row.key} style={[styles.row, index ? { borderTopColor: colors.line, borderTopWidth: StyleSheet.hairlineWidth } : null]}>
              <View style={styles.copy}>
                <Text style={[styles.label, { color: colors.ink }]}>{row.label}</Text>
                <Text style={[styles.detail, { color: colors.muted }]}>{row.detail}</Text>
              </View>
              <Switch
                accessibilityLabel={row.label}
                disabled={saving}
                value={preferences[row.key]}
                onValueChange={(value) => void save({ ...preferences, [row.key]: value })}
                trackColor={{ false: colors.line, true: colors.soft }}
                thumbColor={preferences[row.key] ? colors.brand : colors.surface}
              />
            </View>
          ))}
        </Card>
      )}
      {message ? <Text style={[styles.message, { color: colors.muted }]}>{message}</Text> : null}
      {preferences ? <Button title="Done" onPress={() => setMessage("Preferences are up to date.")} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  notice: { fontSize: 14, lineHeight: 21 },
  loader: { marginTop: 28 },
  row: { alignItems: "center", flexDirection: "row", gap: 14, justifyContent: "space-between", paddingVertical: 15 },
  copy: { flex: 1 },
  label: { fontSize: 16, fontWeight: "700" },
  detail: { fontSize: 13, lineHeight: 19, marginTop: 3 },
  message: { fontSize: 14, textAlign: "center" },
});
