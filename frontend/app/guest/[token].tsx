import React from "react";
import { ScrollView, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/src/api";
import { Badge, Card, Emblem, Empty, fmt, KV, Loading, money } from "@/src/components/ui";
import { makeStyles } from "@/src/theme";

export default function GuestView() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { token } = useLocalSearchParams<{ token: string }>();
  const q = useQuery({ queryKey: ["guest", token], queryFn: () => api<any>(`/guest/${token}`), retry: false });
  const r = q.data?.rental;
  return (
    <ScrollView style={s.root} contentContainerStyle={[s.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }]}>
      <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
        <Emblem />
        <View><Text style={s.brand}>VRDMotors</Text><Text style={s.muted}>Rental work summary (read-only guest link)</Text></View>
      </View>
      {q.isLoading && <Loading />}
      {q.error && <Empty testID="guest-error" icon="link-off" text={String((q.error as Error).message)} />}
      {r && (
        <Card testID="guest-summary">
          <Badge label="READ-ONLY" tone="brand" />
          <KV k="Customer" v={r.customer_name} />
          <KV k="Tractor" v={`${q.data.tractor?.name} (${q.data.tractor?.registration})`} />
          <KV k="Period" v={`${r.start_date} → ${r.end_date}`} />
          <KV k="Working hours" v={`${fmt(r.work_summary?.working_h ?? null, 2, "h")} (estimated)`} />
          <KV k="Field coverage" v={fmt(r.work_summary?.acres ?? null, 2, "acres")} />
          <KV k="Billable" v={`${r.billable_quantity} ${r.billing_method === "hourly" ? "h" : "ac"} · ${r.quantity_basis.toUpperCase()}`} />
          <KV k="Total" v={money(r.total)} testID="guest-total" />
          <KV k="Payment" v={r.payment_status.toUpperCase()} />
          <Text style={s.muted}>Link expires {new Date(q.data.expires_at).toLocaleString()}</Text>
        </Card>
      )}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 16, gap: 16, width: "100%", maxWidth: 640, alignSelf: "center" },
  brand: { fontSize: 22, fontWeight: "900", color: c.brandPrimary },
  muted: { color: c.muted, fontSize: 13 },
}));
