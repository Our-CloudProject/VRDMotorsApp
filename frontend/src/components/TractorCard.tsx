import React from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { makeStyles, statusColor, useTheme } from "@/src/theme";
import { useT } from "@/src/i18n";
import { ago, Badge, co2t, fmt, Icon, inr, StatusPill } from "./ui";

export type Tractor = {
  id: string; name: string; registration: string; status: string; stale: boolean; age_s: number | null; data_source: string; sim: boolean;
  immobilized_sim: boolean; farm_id?: string; device?: any; capabilities: Record<string, string>;
  latest: null | { ts: string; lat: number; lng: number; speed_kmh: number | null; heading: number | null; gps_accuracy_m: number | null;
    ignition_12v_status: boolean | null; aux_voltage: number | null; motor_running: boolean | null; implement_engaged: boolean | null;
    ev_soc_percent: number | null; charging_status: string | null; gsm_signal: number | null; power_connected: boolean | null; telemetry_source: string };
  today?: { working_h: number; acres: number; distance_km: number; co2_saved_t?: number | null; fuel_savings_inr?: number | null; sustain_basis?: string };
};

export function SourceBadge({ tr }: { tr: Tractor }) {
  const t = useT();
  if (tr.stale) return <Badge testID={`stale-badge-${tr.id}`} label={t("stale")} tone="error" icon="clock-alert-outline" />;
  return tr.data_source === "simulator"
    ? <Badge label={t("simulated")} tone="warning" icon="flask-outline" />
    : <Badge label={t("live")} tone="info" icon="access-point" />;
}

export default function TractorCard({ tr, onPress }: { tr: Tractor; onPress?: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const t = useT();
  const l = tr.latest;
  const na = t("notAvailable");
  const w = useWindowDimensions().width < 520 ? "50%" : "25%";
  return (
    <Pressable testID={`tractor-card-${tr.id}`} onPress={onPress} style={({ pressed }) => [s.card, { borderLeftColor: statusColor(colors, tr.status), opacity: pressed ? 0.85 : 1 }]}>
      <View style={s.top}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.name}>{tr.name}</Text>
          <Text style={s.reg}>{tr.registration}</Text>
        </View>
        <View style={{ alignItems: "flex-end", gap: 6 }}>
          <StatusPill status={tr.status} testID={`tractor-status-${tr.id}`} />
          <SourceBadge tr={tr} />
        </View>
      </View>
      <View style={s.grid}>
        <Cell w={w} icon="speedometer" label={t("speed")} value={fmt(l?.speed_kmh, 1, "km/h", na)} testID={`tractor-speed-${tr.id}`} big />
        <Cell w={w} icon="battery-charging-60" label={t("battery")} value={fmt(l?.ev_soc_percent, 0, "%", na)} big />
        <Cell w={w} icon="car-battery" label={t("auxVoltage")} value={fmt(l?.aux_voltage, 1, "V", na)} />
        <Cell w={w} icon="crosshairs-gps" label={t("gps")} value={fmt(l?.gps_accuracy_m, 1, "m", na)} />
        <Cell w={w} icon="signal" label={t("signal")} value={fmt(l?.gsm_signal, 0, "%", na)} />
        <Cell w={w} icon="clock-outline" label={t("workingHours")} value={fmt(tr.today?.working_h ?? 0, 2, "h")} />
        <Cell w={w} icon="texture-box" label={t("acres")} value={fmt(tr.today?.acres ?? 0, 2, "ac")} />
        <Cell w={w} icon="update" label={t("lastUpdate")} value={l ? ago(l.ts) : na} />
        <Cell w={w} icon="leaf" label={`${t("co2Saved")} (${tr.today?.sustain_basis === "simulated" ? "sim." : "est."})`} value={co2t(tr.today?.co2_saved_t, na)} testID={`tractor-co2-${tr.id}`} green />
        <Cell w={w} icon="currency-inr" label={t("fuelSavings")} value={inr(tr.today?.fuel_savings_inr, na)} testID={`tractor-fuel-${tr.id}`} green />
      </View>
      {tr.immobilized_sim && (
        <View style={s.lock}><Icon name="lock" size={14} color={colors.error} /><Text style={{ color: colors.error, fontWeight: "700", fontSize: 12 }}>Restart inhibited (simulated)</Text></View>
      )}
    </Pressable>
  );
}

function Cell({ icon, label, value, big, testID, w, green }: { icon: any; label: string; value: string; big?: boolean; testID?: string; w: any; green?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[s.cell, { width: w }]}>
      <View style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
        <Icon name={icon} size={14} color={green ? colors.success : colors.muted} />
        <Text style={s.cellLabel} numberOfLines={2}>{label}</Text>
      </View>
      <Text testID={testID} style={[s.cellVal, big && { fontSize: 20 }, green && { color: colors.success }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.surfaceSecondary, borderRadius: 16, borderWidth: 1, borderColor: c.border, borderLeftWidth: 6, padding: 14, gap: 12 },
  top: { flexDirection: "row", gap: 8 },
  name: { fontSize: 18, fontWeight: "800", color: c.onSurface },
  reg: { fontSize: 13, color: c.muted, fontWeight: "600" },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 10 },
  cell: { paddingRight: 8, gap: 2 },
  cellLabel: { fontSize: 11, color: c.muted, fontWeight: "600", flexShrink: 1 },
  cellVal: { fontSize: 15, fontWeight: "800", color: c.onSurface },
  lock: { flexDirection: "row", gap: 6, alignItems: "center" },
}));
