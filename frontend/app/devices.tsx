import React, { useState } from "react";
import { Text, View } from "react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { api, cachedGet } from "@/src/api";
import { AppHeader } from "@/src/components/AppHeader";
import { ago, Badge, Btn, Card, Chips, Empty, Field, Icon, KV, Loading, Section, Sheet, toast } from "@/src/components/ui";
import { makeStyles, useTheme } from "@/src/theme";
import { queryClient } from "@/src/query-client";
import QrScanner from "@/src/components/QrScanner";

const CAP_LABEL: Record<string, string> = { gps: "GPS tracking", ignition: "Ignition monitoring", aux_voltage: "Auxiliary voltage", backup_battery: "Internal backup battery",
  power_disconnect: "Power disconnect", vibration: "Vibration", tilt: "Tilt", audio: "Audio", immobilization: "Remote immobilization", bms_can: "BMS / CAN data", implement_sensor: "Implement sensor" };
const capTone = (v: string) => (v === "supported" ? "success" : v === "pending" ? "warning" : v === "simulated" ? "info" : "neutral") as any;
const capText = (v: string) => (v === "pending" ? "PENDING CONFIRMATION" : v === "unsupported" ? "UNAVAILABLE" : v.toUpperCase());
const empty = { device_code: "", imei: "", profile_id: "ajjas_lite_4g", tractor_id: "none", installation_date: new Date().toISOString().slice(0, 10), firmware: "", sim_network: "", status: "pending", qr: "" };

export default function DevicesScreen() {
  const s = useStyles();
  const { colors } = useTheme();
  const profiles = useQuery({ queryKey: ["profiles"], queryFn: () => cachedGet<any[]>("profiles", "/device-profiles") });
  const devices = useQuery({ queryKey: ["devices"], queryFn: () => api<any[]>("/devices") });
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => cachedGet<any>("dashboard", "/dashboard") });
  const [prof, setProf] = useState("ajjas_lite_4g");
  const [form, setForm] = useState<any | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [scan, setScan] = useState(false);
  const reg = useMutation({
    mutationFn: (f: any) => api("/devices", { method: "POST", body: { ...f, tractor_id: f.tractor_id === "none" ? null : f.tractor_id, firmware: f.firmware || null, sim_network: f.sim_network || null } }),
    onSuccess: (r: any) => { setKey(r.api_key); setForm(null); queryClient.invalidateQueries({ queryKey: ["devices"] }); },
    onError: (e: any) => toast(e.message, "error"),
  });
  const rotate = useMutation({ mutationFn: (id: string) => api(`/devices/${id}/rotate-key`, { method: "POST" }), onSuccess: (r: any) => setKey(r.api_key) });
  const p = profiles.data?.find((x) => x.id === prof);
  const parseQr = (txt: string) => {
    const f = { ...form, qr: txt };
    try {
      const j = JSON.parse(txt);
      Object.assign(f, { device_code: j.device_id ?? j.id ?? f.device_code, imei: j.imei ?? j.serial ?? f.imei, profile_id: j.model ?? f.profile_id, firmware: j.firmware ?? f.firmware });
    } catch {
      const m = txt.match(/\d{15}/);
      if (m) f.imei = m[0];
    }
    setForm(f);
  };
  const trName = (id: string) => (dash.data?.tractors ?? []).find((x: any) => x.id === id)?.name ?? "Unassigned";

  return (
    <View style={s.root}>
      <AppHeader title="VRD Device Manager" back />
      <KeyboardAwareScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" bottomOffset={24}>
        <Card style={{ backgroundColor: colors.brandTertiary }} testID="wiring-safety-notice">
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}><Icon name="alert" size={22} color={colors.warning} /><Text style={s.title}>Installation safety</Text></View>
          <Text style={s.body}>Wired GPS trackers must use an OEM-approved, fused auxiliary (12V) power connection within the verified device input-voltage range. Never connect standard GPS trackers directly to high-voltage traction batteries.</Text>
        </Card>
        {form ? (
          <Section title="Register device" testID="device-form">
            <Card>
              <Btn testID="scan-qr-button" variant="outline" icon="qrcode-scan" label="Scan QR code" onPress={() => setScan(true)} />
              <Field label="QR / label payload (scanned or pasted)" testID="device-qr-input" value={form.qr} onChangeText={parseQr} placeholder='{"device_id":"AJJ-PM-0007","imei":"8612..."}' multiline />
              <Field label="Device ID" testID="device-code-input" value={form.device_code} onChangeText={(v) => setForm({ ...form, device_code: v })} />
              <Field label="IMEI / serial number" testID="device-imei-input" value={form.imei} onChangeText={(v) => setForm({ ...form, imei: v })} keyboardType="number-pad" />
              <Text style={s.label}>Device model</Text>
              <Chips testIDPrefix="device-model" value={form.profile_id} onChange={(k) => setForm({ ...form, profile_id: k })} items={(profiles.data ?? []).filter((x) => x.id !== "vrd_simulator").map((x) => ({ key: x.id, label: x.name }))} />
              <Text style={s.label}>Assigned tractor</Text>
              <Chips testIDPrefix="device-tractor" value={form.tractor_id} onChange={(k) => setForm({ ...form, tractor_id: k })} items={[{ key: "none", label: "None" }, ...(dash.data?.tractors ?? []).map((x: any) => ({ key: x.id, label: x.name }))]} />
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                <Field label="Installation date" testID="device-install-input" value={form.installation_date} onChangeText={(v) => setForm({ ...form, installation_date: v })} />
                <Field label="Firmware (optional)" testID="device-firmware-input" value={form.firmware} onChangeText={(v) => setForm({ ...form, firmware: v })} />
                <Field label="SIM network (optional)" testID="device-sim-input" value={form.sim_network} onChangeText={(v) => setForm({ ...form, sim_network: v })} />
              </View>
              <Text style={s.label}>Status</Text>
              <Chips testIDPrefix="device-status" value={form.status} onChange={(k) => setForm({ ...form, status: k })} items={[{ key: "pending", label: "Pending" }, { key: "active", label: "Active" }, { key: "inactive", label: "Inactive" }]} />
              <Btn testID="register-device-button" icon="chip" label="Register device" loading={reg.isPending} disabled={form.device_code.length < 3 || form.imei.length < 6} onPress={() => reg.mutate(form)} />
              <Btn testID="cancel-device-button" variant="outline" label="Cancel" onPress={() => setForm(null)} />
            </Card>
          </Section>
        ) : <Btn testID="new-device-button" icon="plus" label="Register new device" onPress={() => setForm({ ...empty })} />}

        <Section title="Registered devices">
          {devices.isLoading && <Loading />}
          {(devices.data ?? []).map((d) => (
            <Card key={d.id} testID={`device-card-${d.device_code}`}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={[s.title, { flex: 1 }]}>{d.device_code}</Text>
                <Badge label={d.status.toUpperCase()} tone={d.status === "active" ? "success" : d.status === "pending" ? "warning" : "neutral"} />
              </View>
              <KV k="Model" v={profiles.data?.find((x) => x.id === d.profile_id)?.name ?? d.profile_id} />
              <KV k="IMEI / serial" v={d.imei} />
              <KV k="Tractor" v={trName(d.tractor_id)} />
              <KV k="Installed" v={d.installation_date ?? "—"} />
              <KV k="Firmware / SIM" v={`${d.firmware ?? "Not Available"} / ${d.sim_network ?? "Not Available"}`} />
              <KV k="Last seen" v={ago(d.last_seen)} />
              {d.profile_id !== "vrd_simulator" && <Btn small variant="outline" testID={`rotate-key-${d.device_code}`} icon="key-change" label="Rotate API key" onPress={() => rotate.mutate(d.id)} />}
            </Card>
          ))}
          {devices.data && !devices.data.length && <Empty text="No devices" />}
        </Section>

        <Section title="Capability profiles">
          <Chips testIDPrefix="profile" value={prof} onChange={setProf} items={(profiles.data ?? []).map((x) => ({ key: x.id, label: x.name }))} />
          {p && (
            <Card testID="capability-matrix" style={{ gap: 0 }}>
              {Object.entries(p.capabilities as Record<string, string>).map(([k, v]) => (
                <View key={k} style={s.capRow}><Text style={s.body}>{CAP_LABEL[k] ?? k}</Text><Badge testID={`cap-${k}`} label={capText(v)} tone={capTone(v)} /></View>
              ))}
              <Text style={[s.muted, { paddingTop: 8 }]}>VRD hardware capabilities are pending confirmation until verified with official hardware documentation. Unsupported readings are shown as Not Available, never invented.</Text>
            </Card>
          )}
        </Section>
      </KeyboardAwareScrollView>
      <QrScanner visible={scan} onClose={() => setScan(false)} onScan={(d) => parseQr(d)} />
      <Sheet visible={!!key} onClose={() => setKey(null)} title="Device API key" testID="device-key-sheet">
        <Text style={s.muted}>Shown only once. Configure the device to send it in the X-Device-API-Key header to POST /api/v1/telemetry/ingest.</Text>
        <Text selectable testID="device-api-key" style={[s.title, { fontFamily: "monospace" }]}>{key}</Text>
        <Btn testID="close-key-button" label="I have saved it" onPress={() => setKey(null)} />
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 16, gap: 12, paddingBottom: 32, width: "100%", maxWidth: 900, alignSelf: "center" },
  title: { fontWeight: "800", fontSize: 16, color: c.onSurface },
  body: { color: c.onSurfaceSecondary, fontSize: 14, flexShrink: 1 },
  label: { fontWeight: "700", fontSize: 13, color: c.onSurfaceTertiary },
  muted: { color: c.muted, fontSize: 13 },
  capRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.divider, gap: 8 },
}));
