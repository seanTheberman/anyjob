import { useCallback } from "react";
import { useFocusEffect } from "expo-router";
import type { BookingTokenBreakdown } from "@/lib/booking-token";
import { ServiceAnswers, type ServiceAnswer } from "@/components/service-answers";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Alert, StyleSheet, Text, View } from "react-native";

import { api, jsonBody } from "@/lib/api";
import {
  Avatar,
  Button,
  Card,
  ErrorState,
  Header,
  LoadingState,
  Pill,
  Rating,
  RowLink,
  Screen,
} from "@/components/ui";
import { colors } from "@/theme/tokens";

type LooseRow = Record<string, any>;

function privateRequestCopy(item: LooseRow) {
  const provider = item.target_provider_name || "the selected provider";
  if (item.provider_decision_status === "accepted") {
    return {
      title: `${provider} accepted your request`,
      body: "Review the provider quote below. Payment is now available.",
      tone: "success" as const,
    };
  }
  if (item.provider_decision_status === "rejected") {
    return {
      title: `${provider} declined your request`,
      body: item.provider_rejection_reason || "You can choose another provider or post the job publicly.",
      tone: "neutral" as const,
    };
  }
  return {
    title: `Requirements sent to ${provider}`,
    body: "The provider is reviewing the job. You will receive an email when they accept or decline.",
    tone: "info" as const,
  };
}

export default function RequestDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const client = useQueryClient();
  const detail = useQuery({
    queryKey: ["request", id],
    queryFn: () => api<any>(`/api/dashboard/requests/${id}`),
    placeholderData: () => {
      const cached = client.getQueryData<any>(["requests"]);
      const rows = cached?.requests || cached?.inquiries || [];
      const inquiry = rows.find((row: LooseRow) => String(row.id) === String(id));
      return inquiry ? { inquiry } : undefined;
    },
  });
  const bids = useQuery({
    queryKey: ["bids", id],
    queryFn: () => api<any>(`/api/bids?inquiry_id=${id}`),
  });

  const { refetch: reloadQuotes } = bids;
  useFocusEffect(useCallback(() => { void reloadQuotes(); }, [reloadQuotes]));

  const refresh = async () => {
    await Promise.all([
      detail.refetch(),
      bids.refetch(),
      client.invalidateQueries({ queryKey: ["requests"] }),
      client.invalidateQueries({ queryKey: ["notifications"] }),
    ]);
  };
  const status = useMutation({
    mutationFn: (next: string) =>
      api(`/api/dashboard/requests/${id}`, {
        method: "PATCH",
        ...jsonBody({ status: next }),
      }),
    onSuccess: refresh,
    onError: (error: Error) => Alert.alert("Could not update job", error.message),
  });
  const accept = useMutation({
    mutationFn: ({bidId, expectedFeeCents}: {bidId: string; expectedFeeCents: number}) =>
      api<any>("/api/payments/bid-checkout", {
        method: "POST",
        ...jsonBody({ bid_id: bidId, client: "mobile", expectedFeeCents }),
      }),
    onSuccess: async (data) => {
      if (data.checkoutUrl && !data.dummyPayment) {
        const returnUrl = `anyjob://requests/${id}`;
        const result = await WebBrowser.openAuthSessionAsync(data.checkoutUrl, returnUrl);
        await refresh();

        if (result.type === "success") {
          const payment = Linking.parse(result.url).queryParams?.payment;
          Alert.alert(
            payment === "success" ? "Payment confirmed" : payment === "reconciliation_required" ? "Payment needs review" : "Payment confirmation pending",
            payment === "success"
              ? "The provider is confirmed and chat is now unlocked."
              : payment === "reconciliation_required"
                ? "Your payment was received, but the booking needs review. Please contact support before paying again."
                : "We could not confirm the booking yet. Refresh this request and check with support before paying again.",
          );
        }
        return;
      }
      await refresh();
      Alert.alert(
        "Checkout unavailable",
        "No checkout link was returned. Please try again later or contact support.",
      );
    },
    onError: (error: Error) => { void reloadQuotes(); Alert.alert("Could not accept quote", error.message); },
  });
  const decline = useMutation({
    mutationFn: (bidId: string) =>
      api("/api/bids", {
        method: "PATCH",
        ...jsonBody({ bid_id: bidId, action: "reject" }),
      }),
    onSuccess: async () => {
      await refresh();
      Alert.alert("Quote declined", "The quote is no longer active for this job.");
    },
    onError: (error: Error) => Alert.alert("Could not decline quote", error.message),
  });

  if (detail.isLoading) return <Screen><LoadingState /></Screen>;
  if (detail.isError) {
    return (
      <Screen>
        <ErrorState
          message={(detail.error as Error).message}
          retry={() => void detail.refetch()}
        />
      </Screen>
    );
  }

  const item: LooseRow = detail.data?.inquiry || {};
  const title = String(item.job_description || "Service request")
    .replace(/^Title:\s*/i, "")
    .split("\n")[0];
  const rows: LooseRow[] = bids.data?.bids || [];
  const isPrivate = item.request_visibility === "private";
  const privateCopy = isPrivate ? privateRequestCopy(item) : null;
  const paymentUnlocked = !isPrivate || item.provider_decision_status === "accepted";

  return (
    <Screen>
      <Header
        title={title}
        subtitle={`${item.city || "Ireland"} · ${item.preferred_date || "Flexible"}`}
      />
      <Button title="Manage job" variant="secondary" onPress={() => router.push(`/job-management/${id}` as never)} />
      <View style={styles.pills}>
        <Pill
          text={item.status || "pending"}
          tone={item.status === "completed" ? "success" : "info"}
        />
        {isPrivate ? <Pill text="Private request" tone="brand" /> : null}
      </View>

      {privateCopy ? (
        <Card style={privateCopy.tone === "success" ? styles.acceptedCard : styles.privateCard}>
          <Text style={styles.heading}>{privateCopy.title}</Text>
          <Text style={styles.body}>{privateCopy.body}</Text>
          {item.conversation_id ? (
            <RowLink
              title="Open requirements messages"
              onPress={() => router.push(`/conversation/${item.conversation_id}`)}
            />
          ) : null}
        </Card>
      ) : null}

      <Card>
        <Text style={styles.heading}>Job description</Text>
        <ServiceAnswers mode={item.fulfillment_mode} answers={item.service_answers}/>
        <Text style={styles.body}>
          {String(item.job_description || "").replace(/^Title:[^\n]*\n+/i, "")}
        </Text>
        <View style={styles.price}>
          <Text style={styles.muted}>Budget</Text>
          <Text style={styles.amount}>
            €{item.budget_range_min || 0}–{item.budget_range_max || "Open"}
          </Text>
        </View>
      </Card>

      {item.visit_verification_code ? (
        <VisitCodeCard code={item.visit_verification_code} audience="buyer" />
      ) : null}
      {item.status === "bid_accepted" || item.status === "confirmed" ? (
        <Button title="Start job" loading={status.isPending} onPress={() => status.mutate("in_progress")} />
      ) : null}
      {item.status === "in_progress" ? (
        <Button title="Mark completed" loading={status.isPending} onPress={() => status.mutate("completed")} />
      ) : null}
      {item.status === "completed" ? (
        <Button
          title="Leave provider review"
          onPress={() => router.push(`/review/new?serviceInquiryId=${id}&type=buyer_to_seller`)}
        />
      ) : null}

      <Text style={styles.section}>Quotes</Text>
      {bids.isLoading ? (
        <LoadingState label="Loading quotes..." />
      ) : rows.length === 0 ? (
        <Card>
          <Text style={styles.muted}>
            {isPrivate && item.provider_decision_status === "pending"
              ? "Waiting for the selected provider to review your requirements."
              : "No provider quotes yet."}
          </Text>
        </Card>
      ) : (
        rows.map((bid) => {
          const name = [bid.provider?.first_name, bid.provider?.last_name]
            .filter(Boolean)
            .join(" ") || "Provider";
          const sellerQuote = Number(bid.amount || 0);
          const fees: BookingTokenBreakdown = bid.fees;
          if (!fees) return <Card key={bid.id}><Text style={styles.muted}>Refresh to load current quote fees.</Text></Card>;
          const { bookingToken: bookingPayment, buyerTotal } = fees;
          return (
            <Card key={bid.id}>
              <View style={styles.provider}>
                <Avatar name={name} uri={bid.provider?.profile_image_url} />
                <View style={styles.flex}>
                  <Text style={styles.heading}>{name}</Text>
                  <Rating value={bid.provider?.rating} count={bid.provider?.review_count} />
                  <Text style={styles.muted}>{bid.provider?.total_jobs || 0} completed jobs</Text>
                </View>
                <Text style={styles.quote}>€{Number(bid.amount).toFixed(2)}</Text>
              </View>
              {bid.message ? <Text style={styles.body}>{bid.message}</Text> : null}
              <View style={styles.paymentBreakdown}>
                <View style={styles.paymentRow}>
                  <Text style={styles.muted}>Pay provider directly</Text>
                  <Text style={styles.paymentValue}>€{sellerQuote.toFixed(2)}</Text>
                </View>
                {fees.rateBps > 0 && <>
                  <View style={styles.paymentRow}>
                    <Text style={styles.muted}>Platform fee ({fees.rateBps/100}%)</Text>
                    <Text style={styles.paymentValue}>€{fees.platformFee.toFixed(2)}</Text>
                  </View>
                  <View style={styles.paymentRow}>
                    <Text style={styles.muted}>Connection fee</Text>
                    <Text style={styles.paymentValue}>{fees.waived ? "Waived with pass" : "€"+fees.connectionFee.toFixed(2)}</Text>
                  </View>
                  {!fees.waived && bid.status==="pending" && <Button variant="ghost" title="View annual connection pass" onPress={()=>router.push("/plans")}/>}
                </>}
                <View style={styles.paymentRow}>
                  <Text style={styles.muted}>AnyJob online fee</Text>
                  <Text style={styles.paymentValue}>€{bookingPayment.toFixed(2)}</Text>
                </View>
                <View style={styles.paymentRow}>
                  <Text style={styles.heading}>Quote total</Text>
                  <Text style={styles.quote}>€{buyerTotal.toFixed(2)}</Text>
                </View>
              </View>
              <Pill text={bid.status} tone={bid.status === "accepted" ? "success" : "info"} />
              {bid.status === "accepted" && bid.visit_verification_code ? (
                <VisitCodeCard code={bid.visit_verification_code} audience="buyer" />
              ) : null}
              {bid.status === "pending" && paymentUnlocked ? (
                <View style={styles.quoteActions}>
                  <Button
                    title={`Pay €${bookingPayment.toFixed(2)} and accept`}
                    loading={accept.isPending}
                    onPress={() => accept.mutate({bidId:bid.id, expectedFeeCents:Math.round(bookingPayment*100)})}
                  />
                  <Button
                    title="Decline quote"
                    variant="secondary"
                    loading={decline.isPending && decline.variables === bid.id}
                    onPress={() =>
                      Alert.alert(
                        "Decline this quote?",
                        "You can still accept another provider's quote.",
                        [
                          { text: "Cancel", style: "cancel" },
                          { text: "Decline", style: "destructive", onPress: () => decline.mutate(bid.id) },
                        ],
                      )
                    }
                  />
                </View>
              ) : bid.status === "accepted" && item.conversation_id ? (
                <RowLink
                  title="Message provider"
                  onPress={() => router.push(`/conversation/${item.conversation_id}`)}
                />
              ) : null}
            </Card>
          );
        })
      )}
    </Screen>
  );
}

function VisitCodeCard({ code, audience }: { code: string; audience: "buyer" | "provider" }) {
  return (
    <Card style={styles.codeCard}>
      <Text style={styles.codeLabel}>Visit verification code</Text>
      <Text style={styles.code}>{code}</Text>
      <Text style={styles.codeHelp}>
        {audience === "buyer"
          ? "Ask the provider to show this code at the door before work starts."
          : "Show this code to the buyer when you arrive."}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  heading: { fontSize: 18, fontWeight: "800", color: colors.ink },
  body: { color: colors.ink, fontSize: 15, lineHeight: 23 },
  muted: { color: colors.muted },
  price: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  amount: { color: colors.success, fontSize: 20, fontWeight: "900" },
  section: { fontSize: 20, fontWeight: "800", color: colors.ink, marginTop: 8 },
  provider: { flexDirection: "row", alignItems: "center", gap: 10 },
  paymentBreakdown: { gap: 7, padding: 12, borderRadius: 12, backgroundColor: "#f8fafc" },
  paymentRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  paymentValue: { color: colors.ink, fontSize: 15, fontWeight: "800" },
  quoteActions: { gap: 8 },
  quote: { color: colors.ink, fontWeight: "900", fontSize: 20 },
  privateCard: { backgroundColor: "#fff7ed", borderColor: "#fed7aa" },
  acceptedCard: { backgroundColor: "#ecfdf5", borderColor: "#a7f3d0" },
  codeCard: { backgroundColor: "#eff6ff", borderColor: "#bfdbfe" },
  codeLabel: { color: "#1d4ed8", fontSize: 12, fontWeight: "900", textTransform: "uppercase" },
  code: { color: "#172554", fontSize: 34, fontWeight: "900", letterSpacing: 10, fontVariant: ["tabular-nums"] },
  codeHelp: { color: "#1e40af", fontSize: 13, lineHeight: 19, fontWeight: "700" },
});
