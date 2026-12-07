import React, { useEffect, useMemo, useRef, useState } from "react";
import { Linking, ScrollView, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { api, fileUrl } from "@/src/api";
import { AppHeader } from "@/src/components/AppHeader";
import FleetMap from "@/src/components/FleetMap";
import { Badge, Btn, Card, Chips, co2t, Empty, Field, fmt, Icon, inr, KV, Loading, Metric, Section, Segmented, istT, istHM, istD } from "@/src/components/ui";
import { useIsWide } from "@/src/navigation";
import { makeStyles, useTheme } from "@/src/theme";
import { useT } from "@/src/i18n";
import { usePrefs } from "@/src/prefs";
import { useDashboard } from "./index";

const istDate = (offset: number) => {
  const d = new Date(Date.now() + 5.5 * 3600000 - offset * 86400000);
  return d.toISOString().slice(0, 10);
};

export default function WorkScreen() {
  const s = useStyles();
  const t = useT();
  const [tab, setTab] = useState("playback");
  return (
    <View style={s.root}>
      <AppHeader title={t("work")} />
      <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <Segmented testIDPrefix="work-tab" value={tab} onChange={setTab} items={[{ key: "playback", label: t("playback") }, { key: "hours", label: t("hours") }]} />
      </View>
      {tab === "playback" ? <Playback /> : <Hours />}
    </View>
  );
}

function Playback() {
  const s = useStyles();
  const t = useT();
  const wide = useIsWide();
  const { colors } = useTheme();
  const { layer } = usePrefs();
  const params = useLocalSearchParams<{ tractor?: string }>();
  const dash = useDashboard();
  const trs = (dash.data?.tractors ?? []).filter((x: any) => x.sim || x.latest);
  const [tid, setTid] = useState<string>(params.tractor ?? "trk_001");
  const [date, setDate] = useState(istDate(1));
  const [shift, setShift] = useState("all");
  const [op, setOp] = useState("all");
  const [plot, setPlot] = useState("auto");
  const [width, setWidth] = useState("1.8");
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [barW, setBarW] = useState(1);
  useEffect(() => { if (params.tractor) setTid(params.tractor); }, [params.tractor]);

  const shifts = useQuery({ queryKey: ["shifts", tid], queryFn: () => api<any[]>(`/shifts?tractor_id=${tid}`) });
  const dayShifts = (shifts.data ?? []).filter((x) => new Date(new Date(x.start).getTime() + 5.5 * 3600000).toISOString().slice(0, 10) === date);
  const operators = Array.from(new Map((shifts.data ?? []).map((x) => [x.operator_id, x.operator_name])).entries());
  const qs = `tractor_id=${tid}&date=${date}${shift !== "all" ? `&shift_id=${shift}` : ""}${op !== "all" ? `&operator_id=${op}` : ""}${plot !== "auto" ? `&plot_id=${plot}` : ""}&width_m=${parseFloat(width) || 1.8}`;
  const pb = useQuery({ queryKey: ["playback", qs], queryFn: () => api<any>(`/playback?${qs}`) });
  const pts: any[] = pb.data?.points ?? [];
  useEffect(() => { setIdx(0); setPlaying(false); }, [qs]);

  const timer = useRef<any>(null);
  useEffect(() => {
    clearInterval(timer.current);
    if (playing) timer.current = setInterval(() => setIdx((i) => { if (i >= pts.length - 1) { setPlaying(false); return i; } return Math.min(i + speed, pts.length - 1); }), 250);
    return () => clearInterval(timer.current);
  }, [playing, speed, pts.length]);

  const segments = useMemo(() => {
    const out: { coords: number[][]; working: boolean }[] = [];
    let cur: { coords: number[][]; working: boolean } | null = null;
    pts.slice(0, idx === 0 ? pts.length : idx + 1).forEach((p, i) => {
      const gap = i > 0 && new Date(p.t).getTime() - new Date(pts[i - 1].t).getTime() > 90000;
      if (!cur || cur.working !== p.w || gap) {
        if (cur && !gap) cur.coords.push([p.lat, p.lng]);
        cur = { coords: [[p.lat, p.lng]], working: p.w };
        out.push(cur);
      } else cur.coords.push([p.lat, p.lng]);
    });
    return out;
  }, [pts, idx]);

  const mapData = useMemo(() => ({
    layer, fit: "path" as const, fitKey: `pb-${qs}-${pts.length}`,
    plots: pb.data?.plot ? [{ id: pb.data.plot.id, name: pb.data.plot.name, coords: pb.data.plot.coords }] : [],
    coverage: idx === 0 || idx >= pts.length - 1 ? pb.data?.coverage?.geometry ?? [] : [],
    segments,
    start: pts[0] ? [pts[0].lat, pts[0].lng] : null, end: pts.length ? [pts[pts.length - 1].lat, pts[pts.length - 1].lng] : null,
    marker: pts[idx] ? { lat: pts[idx].lat, lng: pts[idx].lng, h: pts[idx].h } : null,
  }), [pb.data, segments, idx, pts, layer, qs]);

  const cov = pb.data?.coverage;
  const st = pb.data?.stats;
  const seek = (x: number) => setIdx(Math.max(0, Math.min(pts.length - 1, Math.round((x / barW) * (pts.length - 1)))));
  return (
    <ScrollView contentContainerStyle={s.content}>
      <Chips testIDPrefix="pb-tractor" value={tid} onChange={setTid} items={trs.map((x: any) => ({ key: x.id, label: x.name }))} />
      <Chips testIDPrefix="pb-date" value={date} onChange={(d) => { setDate(d); setShift("all"); }} items={Array.from({ length: 8 }, (_, i) => ({ key: istDate(i), label: i === 0 ? "Today" : i === 1 ? "Yesterday" : istDate(i).slice(5) }))} />
      <Chips testIDPrefix="pb-shift" value={shift} onChange={setShift} items={[{ key: "all", label: "All day" }, ...dayShifts.map((x) => ({ key: x.id, label: `Shift ${istHM(x.start)}` }))]} />
      <Chips testIDPrefix="pb-operator" value={op} onChange={setOp} items={[{ key: "all", label: "All operators" }, ...operators.map(([id, n]) => ({ key: String(id), label: String(n) }))]} />
      <Chips testIDPrefix="pb-plot" value={plot} onChange={setPlot} items={[{ key: "auto", label: "Assigned plot" }, ...(dash.data?.plots ?? []).map((p: any) => ({ key: p.id, label: p.name }))]} />
      <View style={[{ gap: 16 }, wide && { flexDirection: "row" }]}>
        <View style={{ flex: wide ? 1.4 : undefined, gap: 12 }}>
          <Card style={{ padding: 0, overflow: "hidden" }}>
            <FleetMap testID="playback-map" data={mapData} style={{ height: wide ? 480 : 340 }} />
          </Card>
          <Card>
            {pb.isLoading ? <Loading /> : !pts.length ? <Empty testID="playback-empty" text="No telemetry for this filter" /> : (
              <>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Btn testID="playback-play-button" icon={playing ? "pause" : "play"} label={playing ? t("pause") : t("play")} onPress={() => { if (idx >= pts.length - 1) setIdx(0); setPlaying(!playing); }} />
                  <View style={{ flexDirection: "row", gap: 4, flex: 1, justifyContent: "flex-end" }}>
                    {[1, 2, 5, 10].map((x) => <Btn key={x} small testID={`playback-speed-${x}x`} variant={speed === x ? "primary" : "outline"} label={`${x}x`} onPress={() => setSpeed(x)} />)}
                  </View>
                </View>
                <View testID="playback-scrubber" onLayout={(e) => setBarW(e.nativeEvent.layout.width)} style={s.bar}
                  onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
                  onResponderGrant={(e) => { setPlaying(false); seek(e.nativeEvent.locationX); }} onResponderMove={(e) => seek(e.nativeEvent.locationX)}>
                  <View pointerEvents="none" style={[s.barFill, { width: `${(idx / Math.max(1, pts.length - 1)) * 100}%` }]} />
                  <View pointerEvents="none" style={[s.knob, { left: `${(idx / Math.max(1, pts.length - 1)) * 100}%` }]} />
                </View>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <Text style={s.muted} testID="playback-time">{istT(pts[idx].t)} · {fmt(pts[idx].s, 1, "km/h")}</Text>
                  <Text style={s.muted}>{idx + 1}/{pts.length}</Text>
                </View>
                <View style={{ flexDirection: "row", gap: 12 }}>
                  <Legend color="#00E676" label="Working (implement engaged)" /><Legend color="#FFB300" label="Non-working" dashed />
                </View>
              </>
            )}
          </Card>
        </View>
        <View style={{ flex: wide ? 1 : undefined, gap: 12 }}>
          <Section title={t("coverage")} right={<View style={{ flexDirection: "row", gap: 6 }}><Badge label={t("estimated")} tone="warning" />{pb.data?.source === "simulator" && <Badge label={t("simulated")} tone="warning" />}</View>}>
            <View style={s.metrics}>
              <Metric testID="coverage-percent" label="Coverage" value={fmt(cov?.coverage_percent ?? 0, 1)} unit="%" tone={colors.success} />
              <Metric testID="covered-acres" label="Covered (unique)" value={fmt(cov?.covered_acres ?? 0, 2)} unit="ac" />
              <Metric testID="remaining-acres" label={t("remaining")} value={fmt(cov?.remaining_acres ?? 0, 2)} unit="ac" />
              <Metric testID="distance-km" label={t("distance")} value={fmt(st?.distance_km ?? 0, 2)} unit="km" />
              <Metric testID="shift-duration" label={t("duration")} value={fmt(pb.data?.duration_h ?? 0, 2)} unit="h" />
              <Metric label={t("workingHours")} value={fmt(st?.working_h ?? 0, 2)} unit="h" />
            </View>
            <Card style={{ gap: 0 }}>
              <KV k="Raw swath (with overlaps)" v={fmt(cov?.raw_swath_acres ?? 0, 3, "ac")} testID="raw-swath" />
              <KV k="Overlap excluded" v={fmt(cov?.overlap_acres ?? 0, 3, "ac")} testID="overlap-acres" />
              <KV k="Plot area" v={fmt(cov?.plot_acres ?? 0, 2, "ac")} />
              <KV k="Telemetry gaps (not counted)" v={fmt(st?.offline_h ?? 0, 2, "h")} />
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 8 }}>
                <Field label="Implement width (m)" testID="implement-width-input" value={width} onChangeText={setWidth} keyboardType="decimal-pad" />
              </View>
              <Text style={[s.muted, { paddingTop: 8 }]}>Unique area = swath buffer of engaged passes, unioned (no double counting) and clipped to the plot boundary. Gaps over 60 s are never bridged. Estimated: no RTK GPS or verified implement sensor.</Text>
            </Card>
          </Section>
        </View>
      </View>
    </ScrollView>
  );
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  const s = useStyles();
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><View style={{ width: 18, height: 4, backgroundColor: color, opacity: dashed ? 0.7 : 1 }} /><Text style={s.muted}>{label}</Text></View>;
}

function Hours() {
  const s = useStyles();
  const t = useT();
  const { colors } = useTheme();
  const dash = useDashboard();
  const [period, setPeriod] = useState("weekly");
  const [tid, setTid] = useState("all");
  const q = useQuery({ queryKey: ["util", period, tid], queryFn: () => api<any>(`/reports/utilization?period=${period}${tid !== "all" ? `&tractor_id=${tid}` : ""}`) });
  const shifts = useQuery({ queryKey: ["shifts-all"], queryFn: () => api<any[]>("/shifts") });
  const byDate = useMemo(() => {
    const m = new Map<string, { w: number; i: number; c: number }>();
    (q.data?.rows ?? []).forEach((r: any) => { const x = m.get(r.date) ?? { w: 0, i: 0, c: 0 }; x.w += r.working_h; x.i += r.idle_h; x.c += r.charging_h; m.set(r.date, x); });
    return Array.from(m.entries()).slice(-14);
  }, [q.data]);
  const max = Math.max(1, ...byDate.map(([, v]) => v.w + v.i + v.c));
  const tot = q.data?.total;
  const motorBasis = q.data?.rows?.find((r: any) => r.motor_hours_basis !== "not_available")?.motor_hours_basis ?? "not_available";
  return (
    <ScrollView contentContainerStyle={s.content}>
      <Segmented testIDPrefix="period" value={period} onChange={setPeriod} items={[{ key: "daily", label: t("daily") }, { key: "weekly", label: t("weekly") }, { key: "monthly", label: t("monthly") }]} />
      <Chips testIDPrefix="hours-tractor" value={tid} onChange={setTid} items={[{ key: "all", label: t("all") }, ...(dash.data?.tractors ?? []).map((x: any) => ({ key: x.id, label: x.name }))]} />
      {q.isLoading || !tot ? <Loading /> : (
        <>
          <View style={s.metrics}>
            <Metric testID="hours-ignition" label="Ignition ON (12V)" value={fmt(tot.ignition_on_h, 2)} unit="h" />
            <Metric testID="hours-motor" label={`Motor run-hours (${motorBasis})`} value={motorBasis === "not_available" ? t("notAvailable") : fmt(tot.motor_run_h, 2)} unit={motorBasis === "not_available" ? "" : "h"} />
            <Metric testID="hours-working" label="Working (estimated)" value={fmt(tot.working_h, 2)} unit="h" tone={colors.success} />
            <Metric testID="hours-idle" label="Idle" value={fmt(tot.idle_h, 2)} unit="h" tone={colors.warning} />
            <Metric testID="hours-charging" label="Charging (confirmed)" value={fmt(tot.charging_h, 2)} unit="h" tone={colors.info} />
            <Metric testID="hours-offline" label="Offline / unknown" value={fmt(tot.offline_h, 2)} unit="h" tone={colors.offline} />
            <Metric testID="hours-distance" label={t("distance")} value={fmt(tot.distance_km, 1)} unit="km" />
            <Metric testID="hours-acres" label={t("acres")} value={fmt(tot.acres, 2)} unit="ac" />
            <Metric testID="hours-co2" icon="leaf" label={`CO₂ emissions saved (t CO₂, ${tot.sustain_basis})`} value={co2t(tot.co2_saved_t)} tone={colors.success} />
            <Metric testID="hours-fuel" icon="currency-inr" label={`Fuel cost savings vs diesel (${tot.sustain_basis})`} value={inr(tot.fuel_savings_inr)} tone={colors.success} />
          </View>
          <Card testID="utilization-chart">
            <Text style={s.h}>Daily utilization (hours)</Text>
            <View style={s.chart}>
              {byDate.map(([d, v]) => (
                <View key={d} style={{ flex: 1, alignItems: "center", gap: 4 }}>
                  <View style={{ height: 150, justifyContent: "flex-end", width: "70%" }}>
                    <View style={{ height: (v.c / max) * 150, backgroundColor: colors.info, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
                    <View style={{ height: (v.i / max) * 150, backgroundColor: colors.warning }} />
                    <View style={{ height: (v.w / max) * 150, backgroundColor: colors.brandSecondary }} />
                  </View>
                  <Text style={s.tiny}>{d.slice(8)}</Text>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
              <Legend color={colors.brandSecondary} label="Working" /><Legend color={colors.warning} label="Idle" /><Legend color={colors.info} label="Charging" />
            </View>
          </Card>
          {q.data.notes.map((n: string) => <View key={n} style={{ flexDirection: "row", gap: 6 }}><Icon name="information-outline" size={16} color={colors.muted} /><Text style={[s.muted, { flex: 1 }]}>{n}</Text></View>)}
          <Btn testID="export-csv-button" variant="outline" icon="file-delimited-outline" label={t("exportCsv")} onPress={async () => Linking.openURL(await fileUrl(`/reports/utilization.csv?period=${period}${tid !== "all" ? `&tractor_id=${tid}` : ""}`))} />
        </>
      )}
      <Section title={t("shiftHistory")}>
        <Card style={{ gap: 0 }}>
          {(shifts.data ?? []).slice(0, 15).map((x) => (
            <KV key={x.id} k={`${x.operator_name} · ${istD(x.start)}`}
              v={`${istHM(x.start)} – ${x.end ? istHM(x.end) : "ACTIVE"}`} />
          ))}
          {shifts.data && !shifts.data.length && <Empty text="No shifts yet" />}
        </Card>
      </Section>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 16, gap: 12, paddingBottom: 24, width: "100%", maxWidth: 1400, alignSelf: "center" },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  muted: { color: c.muted, fontSize: 12 },
  tiny: { color: c.muted, fontSize: 10 },
  h: { fontWeight: "800", fontSize: 16, color: c.onSurface },
  bar: { height: 44, justifyContent: "center", backgroundColor: c.surfaceTertiary, borderRadius: 22, overflow: "hidden" },
  barFill: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: c.brandTertiary },
  knob: { position: "absolute", width: 24, height: 24, marginLeft: -12, borderRadius: 12, backgroundColor: c.brandPrimary, borderWidth: 3, borderColor: c.surfaceSecondary },
  chart: { flexDirection: "row", alignItems: "flex-end", gap: 2, paddingTop: 8 },
}));
