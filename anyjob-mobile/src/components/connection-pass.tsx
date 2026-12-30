import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useState } from "react";
import { Alert, AppState, Text, View } from "react-native";
import { Button, Card, Field } from "@/components/ui";
import { api, jsonBody } from "@/lib/api";
import {
  FEE_KEY,
  feeDraft,
  feesFromDraft,
  formatMoney,
  type FeeContext,
  type FeeRules,
} from "@/lib/booking-token";
import { useAuth } from "@/providers/auth-provider";
import { useAppTheme } from "@/providers/theme-provider";

export function useFeeQuery(editor = false) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["booking-fees", user?.id, editor],
    queryFn: () => api<FeeContext & { canEdit: boolean }>("/api/booking-fees" + (editor ? "?editor=1" : "")),
  });
  const { refetch } = query;
  useFocusEffect(
    useCallback(() => {
      void refetch();
      const listener = AppState.addEventListener("change", (state) => {
        if (state === "active") void refetch();
      });
      return () => listener.remove();
    }, [refetch]),
  );
  return query;
}

function FeeEditor({ rules, close }: { rules: FeeRules; close: () => void }) {
  const [draft, set] = useState(() => feeDraft(rules));
  const [busy, setBusy] = useState(false);
  const client = useQueryClient();
  const { colors } = useAppTheme();
  async function save() {
    setBusy(true);
    try {
      const value = JSON.stringify(feesFromDraft(draft));
      await api("/api/admin/settings", {
        method: "POST",
        ...jsonBody({ settings: [{ key: FEE_KEY, groupTitle: "Ireland booking fees", value }] }),
      });
      await Promise.all(
        ["booking-fees", "bids", "requests", "job", "tasks"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      close();
      Alert.alert("Fees saved", "New checkouts will use these rates.");
    } catch (e) {
      Alert.alert("Could not save fees", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 12 }}>
      <Text style={{ color: colors.muted }}>
        Each band starts at the amount shown. The last band has no upper limit.
      </Text>
      <Field
        label="Platform fee (%)"
        keyboardType="decimal-pad"
        value={draft.rate}
        onChangeText={(rate) => set({ ...draft, rate })}
      />
      <Field
        label="Annual pass (€)"
        keyboardType="decimal-pad"
        value={draft.annual}
        onChangeText={(annual) => set({ ...draft, annual })}
      />
      {draft.bands.map((b, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <View style={{ flex: 1 }}>
            <Field
              label="From (€)"
              accessibilityLabel={`Band ${i + 1} from`}
              editable={i > 0}
              keyboardType="decimal-pad"
              value={b.from}
              onChangeText={(from) =>
                set({ ...draft, bands: draft.bands.map((v, j) => (i === j ? { ...v, from } : v)) })
              }
            />
          </View>
          <View style={{ flex: 1 }}>
            <Field
              label="Fee (€)"
              accessibilityLabel={`Band ${i + 1} fee`}
              keyboardType="decimal-pad"
              value={b.fee}
              onChangeText={(fee) =>
                set({ ...draft, bands: draft.bands.map((v, j) => (i === j ? { ...v, fee } : v)) })
              }
            />
          </View>
          {i > 0 && (
            <Button
              title="Remove"
              variant="ghost"
              onPress={() => set({ ...draft, bands: draft.bands.filter((_, j) => i !== j) })}
            />
          )}
        </View>
      ))}
      <Button
        title="Add price band"
        disabled={draft.bands.length >= 32}
        variant="secondary"
        onPress={() => set({ ...draft, bands: [...draft.bands, { from: "", fee: "" }] })}
      />
      <Button title="Save Ireland fees" loading={busy} onPress={save} />
      <Button title="Cancel" variant="ghost" disabled={busy} onPress={close} />
    </View>
  );
}

export function ConnectionPass() {
  const fees = useFeeQuery(true);
  const { colors } = useAppTheme();
  const [editing, edit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [show, toggle] = useState(false);
  const client = useQueryClient();
  if (!fees.data)
    return fees.isError ? <Button title="Retry loading fees" onPress={() => void fees.refetch()} /> : null;
  if ((fees.data.country && fees.data.country !== "IE")) return null;
  const { rules, expiresAt, canEdit } = fees.data;
  async function buy() {
    setBusy(true);
    try {
      const result = await api<{ checkoutUrl: string }>("/api/payments/connection-pass", {
        method: "POST",
        ...jsonBody({ client: "mobile", annualCents: rules.annualCents }),
      });
      const browser = await WebBrowser.openAuthSessionAsync(result.checkoutUrl, "anyjob://plans");
      const current = await fees.refetch();
      await Promise.all(["bids", "requests"].map((key) => client.invalidateQueries({ queryKey: [key] })));
      if (browser.type === "success" && !browser.url.includes("cancelled") && !current.data?.expiresAt)
        Alert.alert("Confirmation pending", "Check with support before paying again.");
    } catch (e) {
      Alert.alert("Checkout unavailable", (e as Error).message);
      void fees.refetch();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <Text style={{ color: colors.ink, fontWeight: "800", fontSize: 18 }}>Ireland connection pass</Text>
      <Text style={{ color: colors.muted, lineHeight: 21 }}>
        Skip connection fees for one year. The {rules.rateBps / 100}% platform fee still applies. Pay your
        provider directly. No automatic renewal.
      </Text>
      {expiresAt ? (
        <Text style={{ color: colors.success }}>
          Active until {new Date(expiresAt).toLocaleDateString("en-IE")}
        </Text>
      ) : (
        <Button
          title={`Buy one year for ${formatMoney(rules.annualCents / 100)}`}
          loading={busy}
          onPress={buy}
        />
      )}
      <Button
        title={show ? "Hide fees" : "Standard connection fees"}
        variant="ghost"
        onPress={() => toggle(!show)}
      />
      {show &&
        rules.bands.map((b) => (
          <Text key={b.from} style={{ color: colors.ink }}>
            Jobs from {formatMoney(b.from / 100)} · {formatMoney(b.fee / 100)}
          </Text>
        ))}
      {canEdit &&
        (editing ? (
          <FeeEditor rules={rules} close={() => edit(false)} />
        ) : (
          <Button title="Edit Ireland fees" variant="secondary" onPress={() => edit(true)} />
        ))}
    </Card>
  );
}
