import React, { useMemo, useState } from "react";
import { Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api, cachedGet, fileUrl } from "@/src/api";
import { useSession } from "@/src/auth";
import { AppHeader } from "@/src/components/AppHeader";
import FleetMap from "@/src/components/FleetMap";
import TractorCard, { Tractor } from "@/src/components/TractorCard";
import { ago, Badge, Btn, Card, Chips, co2t, Empty, fmt, inr, KV, Loading, Metric, money, Section, Sheet, toast } from "@/src/components/ui";
import { useIsWide } from "@/src/navigation";
import { makeStyles } from "@/src/theme";
import { useT } from "@/src/i18n";
import { usePrefs } from "@/src/prefs";
import { queryClient } from "@/src/query-client";

export const useDashboard = () =>
  useQuery({ queryKey: ["dashboard"], queryFn: () => cachedGet<any>("dashboard", "/dashboard"), refetchInterval: 5000 });

export const sevTone = (s: string) => (s === "critical" ? "error" : s === "warning" ? "warning" : "info") as any;

export default function Home() {
  const { me } = useSession();
  const s = useStyles();
  if (!me) return <View style={s.root}><AppHeader title="Loading" /><Loading /></View>;
  if (!me.user.org_id) return (
    <View style={s.root}><AppHeader title="Access pending" />
      <Empty testID="pending-access" icon="account-clock" text={`Signed in as ${me.user.phone}. Ask your fleet admin to add this number under Settings → Users, then reopen the app.`} />
    </View>
  );
  return me.user.role === "customer" ? <CustomerHome /> : <FleetHome />;
}

function FleetHome() {
  const s = useStyles();
  const t = useT();
  const wide = useIsWide();
  const { me } = useSession();
  const { layer } = usePrefs();
  const dash = useDashboard();
  const farms = useQuery({ queryKey: ["farms"], queryFn: () => cachedGet<any[]>("farms", "/farms") });
  const [farm, setFarm] = useState("all");
  const d = dash.data;
  const trs: Tractor[] = useMemo(() => (d?.tractors ?? []).filter((x: Tractor) => farm === "all" || x.farm_id === farm), [d, farm]);
  const mapData = useMemo(() => ({
    layer, fit: "all" as const, fitKey: `home-${farm}`,
    plots: (d?.plots ?? []).filter((p: any) => farm === "all" || p.farm_id === farm).map((p: any) => ({ id: p.id, name: p.name, coords: p.coords })),
    tractors: trs.filter((x) => x.latest).map((x) => ({ id: x.id, name: x.name, lat: x.latest!.lat, lng: x.latest!.lng, heading: x.latest!.heading, status: x.status })),
  }), [d, trs, farm, layer]);

  if (!d) return <View style={s.root}><AppHeader title={t("home")} />{dash.error ? <Empty text={String(dash.error.message)} /> : <Loading />}</View>;
  const sm = d.summary;
  const sumOf = (k: string, dg = 2) => { const v = trs.map((x: any) => x.today?.[k]).filter((x: any) => x !== null && x !== undefined); return v.length ? Number(v.reduce((a: number, b: number) => a + b, 0).toFixed(dg)) : null; };
  return (
    <View style={s.root}>
      <AppHeader title={me?.org?.name ?? t("home")} />
      <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={dash.isRefetching} onRefresh={() => dash.refetch()} />}>
        <Chips testIDPrefix="farm-chip" value={farm} onChange={setFarm}
          items={[{ key: "all", label: `${t("all")} farms` }, ...(farms.data ?? []).map((f: any) => ({ key: f.id, label: f.name }))]} />
        {me?.user.role === "operator" && <OperatorPanel tractors={trs} />}
        <View style={s.metrics}>
          <Metric testID="summary-total" icon="tractor-variant" label={t("totalTractors")} value={sm.total} />
          <Metric testID="summary-working" icon="sprout" label={t("activeField")} value={sm.working} tone={s.green.color} />
          <Metric testID="summary-idle" icon="pause-circle-outline" label={t("idle")} value={sm.idle} tone={s.amber.color} />
          <Metric testID="summary-charging" icon="ev-station" label={t("chargingParked")} value={sm.charging_parked} tone={s.blue.color} />
          <Metric testID="summary-offline" icon="wifi-off" label={t("offlineUnknown")} value={sm.offline} tone={s.grey.color} />
          <Metric testID="summary-critical" icon="alert-octagon" label={t("criticalAlerts")} value={sm.critical_alerts} tone={s.red.color} />
        </View>
        <View style={[s.cols, wide && { flexDirection: "row" }]}>
          <View style={{ flex: wide ? 1.3 : undefined, gap: 16 }}>
            <Card style={{ padding: 0, overflow: "hidden" }}>
              <FleetMap testID="dashboard-map" data={mapData} style={{ height: wide ? 460 : 320 }}
                onEvent={(e) => e.type === "tractor" && router.push({ pathname: "/(tabs)/map", params: { id: e.id } })} />
            </Card>
            <Section title={t("todaySummary")} right={<Badge label={t("estimated")} tone="warning" />}>
              <View style={s.metrics}>
                <Metric testID="today-working-hours" label={t("workingHours")} value={fmt(sumOf("working_h"), 2)} unit="h" />
                <Metric label={t("idle")} value={fmt(sumOf("idle_h"), 2)} unit="h" />
                <Metric label={t("distance")} value={fmt(sumOf("distance_km"), 2)} unit="km" />
                <Metric testID="today-acres" label={t("acres")} value={fmt(sumOf("acres"), 2)} unit="ac" />
                <Metric testID="today-co2" icon="leaf" label={`${t("co2Saved")} (avoided diesel tailpipe)`} value={co2t(sumOf("co2_saved_t", 4))} tone={s.green.color} />
                <Metric testID="today-fuel" icon="currency-inr" label={`${t("fuelSavings")} vs diesel`} value={inr(sumOf("fuel_savings_inr"))} tone={s.green.color} />
              </View>
            </Section>
          </View>
          <View style={{ flex: wide ? 1 : undefined, gap: 16 }}>
            <Section title={t("fleet")}>
              {trs.map((tr) => <TractorCard key={tr.id} tr={tr} onPress={() => router.push({ pathname: "/(tabs)/map", params: { id: tr.id } })} />)}
              {!trs.length && <Empty text="No tractors" />}
            </Section>
            <Section title={t("recentAlerts")} right={<Btn small variant="ghost" label={t("all")} onPress={() => router.push("/(tabs)/alerts")} testID="view-all-alerts-button" />}>
              <Card style={{ gap: 0, paddingVertical: 4 }}>
                {d.alerts.map((a: any) => (
                  <Pressable key={a.id} testID={`recent-alert-${a.id}`} onPress={() => router.push("/(tabs)/alerts")} style={s.alertRow}>
                    <Badge label={a.severity.toUpperCase()} tone={sevTone(a.severity)} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.alertTitle} numberOfLines={1}>{a.title}{a.count > 1 ? ` ×${a.count}` : ""}</Text>
                      <Text style={s.muted} numberOfLines={1}>{a.tractor_name ?? "—"} · {ago(a.last_seen)}</Text>
                    </View>
                  </Pressable>
                ))}
                {!d.alerts.length && <Empty text="No alerts" />}
              </Card>
            </Section>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

function OperatorPanel({ tractors }: { tractors: Tractor[] }) {
  const t = useT();
  const s = useStyles();
  const tr = tractors[0];
  const [sos, setSos] = useState(false);
  const shifts = useQuery({ queryKey: ["shifts", tr?.id], queryFn: () => api<any[]>(`/shifts?tractor_id=${tr.id}`), enabled: !!tr, refetchInterval: 15000 });
  const active = shifts.data?.find((x) => x.status === "active");
  const run = useMutation({
    mutationFn: (kind: string) =>
      kind === "start" ? api("/shifts/start", { method: "POST", body: { tractor_id: tr.id } })
        : kind === "end" ? api(`/shifts/${active.id}/end`, { method: "POST" })
          : api("/sos", { method: "POST", body: { tractor_id: tr.id } }),
    onSuccess: (_r, kind) => {
      toast(kind === "sos" ? "SOS alert sent to fleet admin (in-app)" : kind === "start" ? "Shift started" : "Shift ended", kind === "sos" ? "error" : "success");
      setSos(false);
      queryClient.invalidateQueries({ queryKey: ["shifts"] });
    },
    onError: (e: any) => toast(e.message, "error"),
  });
  if (!tr) return <Empty text="No tractor assigned to you" />;
  const mins = active ? Math.round((Date.now() - new Date(active.start).getTime()) / 60000) : 0;
  return (
    <Card testID="operator-panel">
      <Text style={s.alertTitle}>My tractor: {tr.name}</Text>
      <View style={s.metrics}>
        <Metric testID="operator-speed" label={t("speed")} value={fmt(tr.latest?.speed_kmh, 1)} unit="km/h" />
        <Metric testID="operator-shift-duration" label={t("duration")} value={active ? `${Math.floor(mins / 60)}h ${mins % 60}m` : "—"} />
      </View>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        {active
          ? <Btn testID="end-shift-button" style={{ flex: 1 }} variant="warning" icon="stop-circle-outline" label={t("endShift")} loading={run.isPending} onPress={() => run.mutate("end")} />
          : <Btn testID="start-shift-button" style={{ flex: 1 }} icon="play-circle-outline" label={t("startShift")} loading={run.isPending} onPress={() => run.mutate("start")} />}
        <Btn testID="sos-button" style={{ flex: 1 }} variant="danger" icon="alarm-light" label={t("sos")} onPress={() => setSos(true)} />
      </View>
      <Sheet visible={sos} onClose={() => setSos(false)} title="Send SOS?" testID="sos-sheet">
        <Text style={s.muted}>A critical alert with your tractor location will be sent to the fleet admin in the app. SMS/WhatsApp delivery is not configured in Stage 1.</Text>
        <Btn testID="confirm-sos-button" variant="danger" icon="alarm-light" label="Send SOS now" loading={run.isPending} onPress={() => run.mutate("sos")} />
      </Sheet>
    </Card>
  );
}

function CustomerHome() {
  const s = useStyles();
  const t = useT();
  const q = useQuery({ queryKey: ["rentals"], queryFn: () => cachedGet<any[]>("rentals", "/rentals") });
  return (
    <View style={s.root}>
      <AppHeader title={t("myRentals")} />
      <ScrollView contentContainerStyle={s.content}>
        <Badge label="READ-ONLY RENTAL SUMMARY" tone="brand" />
        {q.isLoading && <Loading />}
        {(q.data ?? []).map((r) => (
          <Card key={r.id} testID={`customer-rental-${r.id}`}>
            <Text style={s.alertTitle}>{r.start_date} → {r.end_date}</Text>
            <KV k="Invoice" v={r.invoice_no ?? "Draft (under review)"} />
            <KV k={t("workingHours")} v={`${fmt(r.work_summary?.working_h ?? null, 2, "h")} (${(r.work_summary?.basis ?? "pending").toUpperCase()})`} />
            <KV k="Field coverage" v={fmt(r.work_summary?.acres ?? null, 2, "acres")} />
            <KV k="Billable quantity" v={`${r.billable_quantity} ${r.billing_method === "hourly" ? "h" : "ac"} · ${r.quantity_basis.toUpperCase()}`} />
            <KV k="Total charges" v={money(r.total)} testID={`customer-rental-total-${r.id}`} />
            <KV k="Payment" v={r.payment_status.toUpperCase()} />
            <Btn testID={`customer-invoice-pdf-${r.id}`} variant="outline" icon="file-pdf-box" label="View invoice PDF" onPress={async () => Linking.openURL(await fileUrl(`/rentals/${r.id}/invoice.pdf`))} />
          </Card>
        ))}
        {q.data && !q.data.length && <Empty text="No rentals assigned to you yet" />}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 16, gap: 16, paddingBottom: 24, width: "100%", maxWidth: 1400, alignSelf: "center" },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  cols: { gap: 16 },
  alertRow: { flexDirection: "row", gap: 10, alignItems: "center", paddingVertical: 10, minHeight: 48, borderBottomWidth: 1, borderBottomColor: c.divider },
  alertTitle: { fontWeight: "800", color: c.onSurface, fontSize: 15 },
  muted: { color: c.muted, fontSize: 13 },
  green: { color: c.success }, grey: { color: c.offline }, amber: { color: c.warning }, blue: { color: c.info }, red: { color: c.error },
}));
