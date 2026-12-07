import React, { useEffect, useMemo, useState } from "react";
import { BackHandler, Linking, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import * as Location from "expo-location";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/src/api";
import { useSession } from "@/src/auth";
import { AppHeader } from "@/src/components/AppHeader";
import FleetMap from "@/src/components/FleetMap";
import { SourceBadge, Tractor } from "@/src/components/TractorCard";
import { ago, Badge, Btn, Card, co2t, fmt, Icon, inr, ist, KV, Sheet, StatusPill, toast, istT } from "@/src/components/ui";
import { usesNativeTabs, useIsWide } from "@/src/navigation";
import { makeStyles, useTheme } from "@/src/theme";
import { useT } from "@/src/i18n";
import { setPrefs, usePrefs } from "@/src/prefs";
import { queryClient } from "@/src/query-client";
import { useDashboard } from "./index";
import { useLocationPermission } from "@/src/useLocationPermission";

const yn = (v: boolean | null | undefined, on: string, off: string, na: string) => (v === null || v === undefined ? na : v ? on : off);

export default function MapScreen() {
  const s = useStyles();
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useIsWide();
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;
  const params = useLocalSearchParams<{ id?: string; alert?: string }>();
  const { height } = useWindowDimensions();
  const { me } = useSession();
  const { layer } = usePrefs();
  const dash = useDashboard();
  const [sel, setSel] = useState<string | null>(params.id ?? null);
  const [focus, setFocus] = useState<{ k: number; c: number[] } | null>(null);
  const [alertOpen, setAlertOpen] = useState(true);
  useEffect(() => { if (params.id) setSel(params.id); }, [params.id]);
  useEffect(() => { setAlertOpen(true); }, [params.alert]);
  const alertQ = useQuery({ queryKey: ["alert", params.alert], queryFn: () => api<any>(`/alerts/${params.alert}`), enabled: !!params.alert, retry: false });
  const [me_, setMe] = useState<number[] | null>(null);
  const [lockSheet, setLockSheet] = useState<null | "lock" | "unlock">(null);
  const [cmd, setCmd] = useState<any>(null);
  const loc = useLocationPermission("We use your phone's location to show where you are and guide you to the tractor on foot.");
  const selectedId = sel;
  const trs: Tractor[] = dash.data?.tractors ?? [];
  const tr = trs.find((x) => x.id === selectedId);
  const plot = (dash.data?.plots ?? []).find((p: any) => p.assigned_tractor_id === tr?.id);
  const owner = me?.user.role === "owner";
  const na = t("notAvailable");
  const close = () => { setSel(null); router.setParams({ id: undefined, alert: undefined } as any); };
  useEffect(() => {
    if (!sel) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { close(); return true; });
    return () => sub.remove();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);
  useEffect(() => {
    if (params.id && dash.data && !trs.some((x) => x.id === params.id)) toast("This tractor is not accessible with your account", "error");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id, dash.data]);

  const data = useMemo(() => ({
    layer, fit: "all" as const,
    fitKey: focus ? `focus-${focus.k}` : "map-init",
    focus: focus?.c ?? null,
    me: me_,
    plots: (dash.data?.plots ?? []).map((p: any) => ({ id: p.id, name: p.name, coords: p.coords })),
    tractors: trs.filter((x) => x.latest).map((x) => ({ id: x.id, name: x.name, lat: x.latest!.lat, lng: x.latest!.lng, heading: x.latest!.heading, status: x.status, selected: x.id === selectedId })),
  }), [dash.data, trs, selectedId, focus, layer, me_]);

  const immob = useMutation({
    mutationFn: (action: string) => api(`/tractors/${tr!.id}/immobilize`, { method: "POST", body: { action, confirm: true } }),
    onSuccess: (r) => { setCmd(r); queryClient.invalidateQueries({ queryKey: ["dashboard"] }); },
    onError: (e: any) => toast(e.message, "error"),
  });

  const walk = async () => {
    if (!tr?.latest) return;
    const dest = `${tr.latest.lat},${tr.latest.lng}`;
    if (await loc.request()) {
      try {
        const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        setMe([p.coords.latitude, p.coords.longitude]);
        Linking.openURL(`https://www.google.com/maps/dir/?api=1&origin=${p.coords.latitude},${p.coords.longitude}&destination=${dest}&travelmode=walking`);
        return;
      } catch { toast("Could not read your GPS position", "warning"); }
    }
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=walking`);
  };

  return (
    <View style={s.root}>
      <AppHeader title={t("map")} />
      <View style={{ flex: 1 }}>
        <FleetMap testID="live-map" data={data} style={{ flex: 1 }} onEvent={(e) => {
          if (e.type === "tractor") setSel(e.id);
          if (e.type === "layer_fallback") { setPrefs({ layer: "street" }); toast("Satellite imagery unavailable — switched to street map", "warning"); }
        }} />
        <View style={s.layerBox}>
          {(["satellite", "street"] as const).map((l) => (
            <Pressable key={l} testID={`layer-${l}-button`} onPress={() => setPrefs({ layer: l })} style={[s.layerBtn, layer === l && { backgroundColor: colors.brandPrimary }]}>
              <Icon name={l === "satellite" ? "satellite-variant" : "map-outline"} size={18} color={layer === l ? colors.onBrandPrimary : colors.onSurface} />
              <Text style={{ color: layer === l ? colors.onBrandPrimary : colors.onSurface, fontWeight: "700", fontSize: 12 }}>{l === "satellite" ? "Satellite" : "Street"}</Text>
            </Pressable>
          ))}
        </View>
        {params.alert && alertOpen && alertQ.data && (
          <Card testID="deeplink-alert-banner" style={s.alertBanner}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Badge label={alertQ.data.severity.toUpperCase()} tone={alertQ.data.severity === "critical" ? "error" : "warning"} />
              {alertQ.data.source === "simulator" && <Badge label="SIMULATED" tone="warning" />}
              <Text style={[s.name, { fontSize: 15, flex: 1 }]} numberOfLines={2}>{alertQ.data.title}</Text>
              <Pressable testID="close-alert-banner" onPress={() => setAlertOpen(false)} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}><Icon name="close" size={20} color={colors.muted} /></Pressable>
            </View>
            <Text style={s.body}>{alertQ.data.message}</Text>
            <Text style={s.muted}>{ist(alertQ.data.last_seen)}</Text>
          </Card>
        )}
        {!tr && (
          <ScrollView horizontal style={[s.pickRow, { bottom: bottomChrome + 16 }]} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }} showsHorizontalScrollIndicator={false}>
            {trs.map((x) => (
              <Pressable key={x.id} testID={`map-pick-${x.id}`} onPress={() => setSel(x.id)} style={s.pick}>
                <StatusPill status={x.status} />
                <Text style={{ fontWeight: "800", color: colors.onSurface }}>{x.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
        {tr && (
          <Card testID="selected-tractor-panel" style={[s.panel, wide && s.panelWide, { bottom: bottomChrome + 16 }]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={s.name} testID="selected-tractor-name">{tr.name}</Text>
                <Text style={s.muted}>{tr.registration} · {t("lastUpdate")}: {tr.latest ? `${istT(tr.latest.ts)} (${ago(tr.latest.ts)})` : na}</Text>
              </View>
              <View style={{ alignItems: "flex-end", gap: 4 }}><StatusPill status={tr.status} /><SourceBadge tr={tr} /></View>
              <Pressable testID="close-panel-button" hitSlop={8} onPress={close} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}>
                <Icon name="close" size={22} color={colors.muted} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: Math.max(180, height * 0.3) }} nestedScrollEnabled>
              <View style={s.kvGrid}>
                <View style={s.kvCol}>
                  <KV k={t("speed")} v={fmt(tr.latest?.speed_kmh, 1, "km/h", na)} testID="panel-speed" />
                  <KV k={t("battery")} v={fmt(tr.latest?.ev_soc_percent, 0, "%", na)} testID="panel-soc" />
                  <KV k={t("auxVoltage")} v={fmt(tr.latest?.aux_voltage, 1, "V", na)} />
                  <KV k={t("ignition")} v={yn(tr.latest?.ignition_12v_status, "ON", "OFF", na)} />
                </View>
                <View style={s.kvCol}>
                  <KV k={t("motor")} v={yn(tr.latest?.motor_running, "RUNNING", "OFF", na)} testID="panel-motor" />
                  <KV k={t("implement")} v={yn(tr.latest?.implement_engaged, "ENGAGED", "RAISED", na)} />
                  <KV k={t("gps")} v={`${fmt(tr.latest?.gps_accuracy_m, 1, "m", na)} · ${fmt(tr.latest?.gsm_signal, 0, "%", na)} sig`} />
                  <KV k={t("currentPlot")} v={plot?.name ?? na} />
                </View>
                <View style={s.kvCol}>
                  <KV k={`${t("co2Saved")} today`} v={co2t((tr as any).today?.co2_saved_t, na)} testID="panel-co2" tone={colors.success} />
                  <KV k={`${t("fuelSavings")} today`} v={`${inr((tr as any).today?.fuel_savings_inr, na)}${(tr as any).today?.sustain_basis ? ` · ${String((tr as any).today.sustain_basis).toUpperCase()}` : ""}`} testID="panel-fuel" tone={colors.success} />
                </View>
              </View>
            </ScrollView>
            <View style={s.actions}>
              <Btn small testID="locate-tractor-button" variant="outline" icon="crosshairs-gps" label={t("locate")} disabled={!tr.latest} onPress={() => tr.latest && setFocus({ k: Date.now(), c: [tr.latest.lat, tr.latest.lng] })} />
              <Btn small testID="walk-to-tractor-button" variant="outline" icon="walk" label={t("walkTo")} disabled={!tr.latest} onPress={walk} />
              <Btn small testID="work-history-button" variant="outline" icon="history" label={t("history")} onPress={() => router.push({ pathname: "/(tabs)/work", params: { tractor: tr.id } })} />
              {owner && <Btn small testID="immobilize-button" variant={tr.immobilized_sim ? "info" : "danger"} icon={tr.immobilized_sim ? "lock-open-variant" : "lock"} label={tr.immobilized_sim ? t("unlock") : t("lock")} onPress={() => { setCmd(null); setLockSheet(tr.immobilized_sim ? "unlock" : "lock"); }} />}
            </View>
            <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
              <Badge testID="audio-capability-badge" icon="microphone" label={`${t("audio")}: ${(tr.capabilities?.audio ?? "unsupported").toUpperCase()}`} tone={tr.capabilities?.audio === "pending" ? "warning" : "neutral"} />
              <Badge icon="engine-off" label={`Immobilizer: ${(tr.capabilities?.immobilization ?? "unsupported").toUpperCase()}`} tone="neutral" />
            </View>
          </Card>
        )}
      </View>
      <Sheet visible={!!lockSheet} onClose={() => setLockSheet(null)} title={lockSheet === "lock" ? "Simulated restart inhibition" : "Simulated unlock"} testID="immobilize-sheet">
        {!cmd ? (
          <>
            <Text style={s.body}>This is a SIMULATED command. No real hardware is controlled. The server will verify fresh telemetry, tractor stationary, motor OFF and implement disengaged. The intended future behaviour is restart inhibition, never sudden motor shutdown. Offline commands are never queued.</Text>
            <Btn testID="confirm-immobilize-button" variant="danger" icon="shield-check" label={`I confirm — ${lockSheet === "lock" ? "lock" : "unlock"} ${tr?.name}`} loading={immob.isPending} onPress={() => immob.mutate(lockSheet!)} />
          </>
        ) : (
          <>
            <Badge testID="immobilize-result" label={cmd.result.toUpperCase()} tone={cmd.result === "acknowledged" ? "success" : "error"} />
            {cmd.states.map((x: any, i: number) => <KV key={i} k={x.state.toUpperCase()} v={istT(x.at)} />)}
            {cmd.reasons.map((r: string, i: number) => <Text key={i} testID={`immobilize-reason-${i}`} style={[s.body, { color: colors.error }]}>• {r}</Text>)}
            <Text style={s.muted}>Recorded in command audit log ({cmd.id}).</Text>
            <Btn testID="close-immobilize-button" label="Done" onPress={() => setLockSheet(null)} />
          </>
        )}
      </Sheet>
      {loc.element}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  layerBox: { position: "absolute", top: 12, right: 12, flexDirection: "row", gap: 4, backgroundColor: c.surfaceSecondary, borderRadius: 12, padding: 4, borderWidth: 1, borderColor: c.border },
  layerBtn: { flexDirection: "row", gap: 4, alignItems: "center", paddingHorizontal: 10, minHeight: 40, borderRadius: 9 },
  pickRow: { position: "absolute", left: 0, right: 0, flexGrow: 0 },
  pick: { flexShrink: 0, backgroundColor: c.surfaceSecondary, borderRadius: 14, padding: 10, gap: 6, borderWidth: 1, borderColor: c.border, minWidth: 140 },
  panel: { position: "absolute", left: 12, right: 12, gap: 8, padding: 14 },
  panelWide: { left: undefined, width: 520 },
  name: { fontSize: 20, fontWeight: "900", color: c.onSurface },
  muted: { color: c.muted, fontSize: 12 },
  body: { color: c.onSurfaceSecondary, fontSize: 14, lineHeight: 20 },
  kvGrid: { flexDirection: "row", gap: 12, flexWrap: "wrap" },
  kvCol: { flex: 1, minWidth: 240 },
  alertBanner: { position: "absolute", top: 64, left: 12, right: 12, gap: 4, padding: 12 },
  actions: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
}));
