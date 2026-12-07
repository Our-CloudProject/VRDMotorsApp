import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { api } from "@/src/api";
import { useSession } from "@/src/auth";
import { AppHeader } from "@/src/components/AppHeader";
import { Badge, Btn, Card, Chips, Field, KV, Section, Segmented, toast } from "@/src/components/ui";
import { makeStyles } from "@/src/theme";
import { FUTURE_LANGS, LANGS, useT } from "@/src/i18n";
import { setPrefs, usePrefs } from "@/src/prefs";
import SustainSettings from "@/src/components/SustainSettings";
import { queryClient } from "@/src/query-client";

const THRESHOLDS: [string, string][] = [
  ["overspeed_kmh", "Default overspeed limit (km/h)"], ["low_aux_voltage", "Low auxiliary voltage (V)"], ["low_soc_percent", "Low traction SoC (%)"],
  ["geofence_tolerance_m", "Geofence boundary tolerance (m)"], ["breach_confirm_points", "Breach confirmation points"], ["offline_after_s", "Offline after (seconds)"],
  ["implement_width_m", "Default implement width (m)"], ["hourly_rate", "Default hourly rate (₹)"], ["per_acre_rate", "Default per-acre rate (₹)"],
];

export default function SettingsScreen() {
  const s = useStyles();
  const t = useT();
  const prefs = usePrefs();
  const { me, refreshMe, logout } = useSession();
  const owner = me?.user.role === "owner";
  const [vals, setVals] = useState<Record<string, string>>({});
  const [orgName, setOrgName] = useState("");
  const [nu, setNu] = useState({ name: "", phone: "", role: "operator" });
  const [farm, setFarm] = useState("");
  useEffect(() => {
    if (me) { setVals(Object.fromEntries(Object.entries(me.settings).map(([k, v]) => [k, String(v)]))); setOrgName(me.org?.name ?? ""); }
  }, [me]);
  const users = useQuery({ queryKey: ["users"], queryFn: () => api<any[]>("/users"), enabled: owner });
  const farms = useQuery({ queryKey: ["farms"], queryFn: () => api<any[]>("/farms"), enabled: !!me?.user.org_id });
  const notif = useQuery({ queryKey: ["notif"], queryFn: () => api<any>("/notification-prefs"), enabled: !!me?.user.org_id });
  const err = (e: any) => toast(e.message, "error");
  const saveSettings = useMutation({
    mutationFn: () => api("/org/settings", { method: "PATCH", body: { name: orgName, settings: Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, parseFloat(v) || 0])) } }),
    onSuccess: () => { toast("Settings saved"); refreshMe(); }, onError: err,
  });
  const addUser = useMutation({
    mutationFn: () => api("/users", { method: "POST", body: { ...nu, assigned_tractor_ids: nu.role === "operator" ? ["trk_001"] : [] } }),
    onSuccess: () => { toast("User added — they can now sign in with this phone number"); setNu({ name: "", phone: "", role: "operator" }); queryClient.invalidateQueries({ queryKey: ["users"] }); }, onError: err,
  });
  const toggleUser = useMutation({
    mutationFn: (u: any) => api(`/users/${u.id}`, { method: "PATCH", body: { active: !u.active } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["users"] }), onError: err,
  });
  const addFarm = useMutation({
    mutationFn: () => api("/farms", { method: "POST", body: { name: farm, location: "" } }),
    onSuccess: () => { setFarm(""); toast("Farm added"); queryClient.invalidateQueries({ queryKey: ["farms"] }); }, onError: err,
  });
  const putNotif = useMutation({
    mutationFn: (p: any) => api("/notification-prefs", { method: "PUT", body: p }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notif"] }), onError: err,
  });

  return (
    <View style={s.root}>
      <AppHeader title={t("settings")} back />
      <KeyboardAwareScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" bottomOffset={24}>
        <Section title={t("language")}>
          <Chips testIDPrefix="lang" value={prefs.lang} onChange={(k) => setPrefs({ lang: k as any })} items={LANGS.map((l) => ({ key: l.code, label: l.label }))} />
          <Text style={s.muted}>Coming later: {FUTURE_LANGS.join(", ")}</Text>
        </Section>
        <Section title={t("theme")}>
          <Segmented testIDPrefix="theme" value={prefs.theme} onChange={(k) => setPrefs({ theme: k as any })} items={[{ key: "light", label: "Light" }, { key: "dark", label: "Dark" }, { key: "system", label: "System" }]} />
        </Section>
        {notif.data && (
          <Section title="Notifications">
            <Card style={{ gap: 8 }}>
              <Chips testIDPrefix="notif-scope" value={notif.data.critical_only ? "critical" : "all"} onChange={(k) => putNotif.mutate({ ...notif.data, critical_only: k === "critical" })} items={[{ key: "all", label: "All alerts" }, { key: "critical", label: "Critical only" }]} />
              {Object.entries(notif.data.provider_status as Record<string, string>).map(([k, v]) => (
                <KV key={k} k={k === "in_app" ? "In-app" : k === "push" ? "Push (FCM)" : k.toUpperCase()} v={<Badge label={v === "active" ? "ACTIVE" : "NOT CONFIGURED"} tone={v === "active" ? "success" : "neutral"} />} />
              ))}
              <Text style={s.muted}>External channels report delivery only once a real provider is configured.</Text>
            </Card>
          </Section>
        )}
        {owner && (
          <>
            <Section title="Farm profile & fleet">
              <Card>
                <Field label="Organization / fleet name" testID="org-name-input" value={orgName} onChangeText={setOrgName} />
                {(farms.data ?? []).map((f) => <KV key={f.id} k="Farm" v={f.name} />)}
                <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
                  <Field label="Add farm" testID="new-farm-input" value={farm} onChangeText={setFarm} placeholder="Farm name" />
                  <Btn testID="add-farm-button" label="Add" disabled={farm.length < 2} onPress={() => addFarm.mutate()} />
                </View>
              </Card>
            </Section>
            <Section title="Thresholds, implement & billing rates">
              <Card>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                  {THRESHOLDS.map(([k, label]) => (
                    <Field key={k} label={label} testID={`setting-${k}`} keyboardType="decimal-pad" value={vals[k] ?? ""} onChangeText={(v) => setVals({ ...vals, [k]: v })} />
                  ))}
                </View>
                <Btn testID="save-settings-button" icon="content-save" label={t("save")} loading={saveSettings.isPending} onPress={() => saveSettings.mutate()} />
              </Card>
            </Section>
            <SustainSettings />
            <Section title="User management">
              <Card style={{ gap: 0 }}>
                {(users.data ?? []).map((u) => (
                  <View key={u.id} style={s.userRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.title}>{u.name}</Text>
                      <Text style={s.muted}>{u.phone} · {u.role} · {u.auth_provider}</Text>
                    </View>
                    {u.id !== me?.user.id && <Btn small testID={`toggle-user-${u.id}`} variant={u.active ? "outline" : "primary"} label={u.active ? "Disable" : "Enable"} onPress={() => toggleUser.mutate(u)} />}
                  </View>
                ))}
              </Card>
              <Card>
                <Field label="Name" testID="new-user-name" value={nu.name} onChangeText={(v) => setNu({ ...nu, name: v })} />
                <Field label="Phone (+91)" testID="new-user-phone" keyboardType="phone-pad" value={nu.phone} onChangeText={(v) => setNu({ ...nu, phone: v })} />
                <Chips testIDPrefix="new-user-role" value={nu.role} onChange={(k) => setNu({ ...nu, role: k })} items={[{ key: "owner", label: "Fleet admin" }, { key: "operator", label: "Operator" }, { key: "customer", label: "Rental customer" }]} />
                <Btn testID="add-user-button" icon="account-plus" label="Add user" disabled={nu.name.length < 2 || nu.phone.replace(/\D/g, "").length < 10} loading={addUser.isPending} onPress={() => addUser.mutate()} />
              </Card>
            </Section>
          </>
        )}
        <Section title="About VRD.ai">
          <Card style={{ gap: 0 }}>
            <KV k="Version" v="1.0.0 · Stage 1" />
            <KV k="Signed in as" v={`${me?.user.name} (${me?.user.role})`} />
            <KV k="Hardware" v="VRD Lite 4G / Pro Max / GO — integration pending" />
            <KV k="Immobilization" v="Simulated only" />
            <Text style={[s.muted, { paddingTop: 8 }]}>Smart Farming. Connected Tractors. Telemetry labelled SIMULATED comes from the built-in simulator, not hardware.</Text>
          </Card>
        </Section>
        <Btn testID="settings-sign-out-button" variant="outline" icon="logout" label={t("signOut")} onPress={logout} />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 16, gap: 16, paddingBottom: 32, width: "100%", maxWidth: 900, alignSelf: "center" },
  title: { fontWeight: "800", fontSize: 15, color: c.onSurface },
  muted: { color: c.muted, fontSize: 13 },
  userRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.divider },
}));
