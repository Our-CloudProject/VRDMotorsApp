import React, { useState } from "react";
import { FlatList, RefreshControl, Text, View } from "react-native";
import { router } from "expo-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api, cachedGet } from "@/src/api";
import { AppHeader } from "@/src/components/AppHeader";
import { ago, Badge, Btn, Card, Chips, Empty, Loading, toast } from "@/src/components/ui";
import { makeStyles, useTheme } from "@/src/theme";
import { useT } from "@/src/i18n";
import { queryClient } from "@/src/query-client";
import { sevTone, useDashboard } from "./index";

export default function AlertsScreen() {
  const s = useStyles();
  const t = useT();
  const { colors } = useTheme();
  const dash = useDashboard();
  const [sev, setSev] = useState("all");
  const [tid, setTid] = useState("all");
  const [unread, setUnread] = useState("all");
  const qs = `?limit=200${sev !== "all" ? `&severity=${sev}` : ""}${tid !== "all" ? `&tractor_id=${tid}` : ""}${unread === "unread" ? "&unread=true" : ""}`;
  const q = useQuery({ queryKey: ["alerts", qs], queryFn: () => cachedGet<any[]>(`alerts${qs}`, `/alerts${qs}`), refetchInterval: 10000 });
  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) => (id === "all" ? api("/alerts/read-all", { method: "POST" }) : api(`/alerts/${id}/${action}`, { method: "POST" })),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["alerts"] }); queryClient.invalidateQueries({ queryKey: ["unread"] }); },
    onError: (e: any) => toast(e.message, "error"),
  });
  return (
    <View style={s.root}>
      <AppHeader title={t("alerts")} />
      <View style={s.filters}>
        <Chips testIDPrefix="alert-sev" value={sev} onChange={setSev} items={[{ key: "all", label: t("all") }, { key: "critical", label: "Critical" }, { key: "warning", label: "Operational" }, { key: "info", label: "Info" }]} />
        <Chips testIDPrefix="alert-tractor" value={tid} onChange={setTid} items={[{ key: "all", label: "All tractors" }, ...(dash.data?.tractors ?? []).map((x: any) => ({ key: x.id, label: x.name }))]} />
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <View style={{ flex: 1 }}><Chips testIDPrefix="alert-read" value={unread} onChange={setUnread} items={[{ key: "all", label: "History" }, { key: "unread", label: "Unread" }]} /></View>
          <Btn small testID="mark-all-read-button" variant="outline" icon="check-all" label={t("markAllRead")} onPress={() => act.mutate({ id: "all", action: "read" })} />
        </View>
      </View>
      {q.isLoading ? <Loading /> : (
        <FlatList
          data={q.data ?? []}
          keyExtractor={(a) => a.id}
          contentContainerStyle={s.list}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
          ListEmptyComponent={<Empty testID="alerts-empty" icon="bell-check-outline" text="No alerts for this filter" />}
          renderItem={({ item: a }) => (
            <Card testID={`alert-item-${a.id}`} style={[s.item, !a.read && { borderColor: colors.error, borderWidth: 1.5 }]}>
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <Badge label={a.severity.toUpperCase()} tone={sevTone(a.severity)} />
                {a.source === "simulator" && <Badge label="SIMULATED" tone="warning" />}
                {a.acknowledged && <Badge label="ACKNOWLEDGED" tone="success" icon="check" />}
                {!a.read && <Badge testID={`alert-unread-${a.id}`} label="UNREAD" tone="error" />}
                {a.count > 1 && <Badge label={`×${a.count} deduplicated`} tone="neutral" />}
              </View>
              <Text style={s.title}>{a.title}</Text>
              <Text style={s.body}>{a.message}</Text>
              <Text style={s.muted}>{a.tractor_name ?? "—"} · {new Date(a.last_seen).toLocaleString()} ({ago(a.last_seen)}){a.lat ? ` · ${a.lat.toFixed(5)}, ${a.lng.toFixed(5)}` : ""}</Text>
              {a.deliveries && <Text style={s.muted}>Delivery: {a.deliveries.map((d: any) => `${d.channel}=${d.status}`).join(", ")}</Text>}
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                {!a.read && <Btn small testID={`alert-read-${a.id}`} variant="outline" label="Mark read" onPress={() => act.mutate({ id: a.id, action: "read" })} />}
                {!a.acknowledged && <Btn small testID={`alert-ack-${a.id}`} icon="check" label={t("acknowledge")} onPress={() => act.mutate({ id: a.id, action: "ack" })} />}
                {a.tractor_id && <Btn small testID={`alert-locate-${a.id}`} variant="outline" icon="map-marker" label={t("viewOnMap")} onPress={() => router.push({ pathname: "/(tabs)/map", params: { id: a.tractor_id } })} />}
              </View>
            </Card>
          )}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  filters: { paddingHorizontal: 16, paddingTop: 8, backgroundColor: c.surface, borderBottomWidth: 1, borderBottomColor: c.divider, paddingBottom: 4 },
  list: { padding: 16, gap: 10, paddingBottom: 24, width: "100%", maxWidth: 960, alignSelf: "center" },
  item: { gap: 6 },
  title: { fontWeight: "800", fontSize: 16, color: c.onSurface },
  body: { color: c.onSurfaceSecondary, fontSize: 14 },
  muted: { color: c.muted, fontSize: 12 },
}));
