import React from "react";
import { ScrollView, Text, View } from "react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";
import { AppHeader } from "@/src/components/AppHeader";
import { Badge, Btn, Card, IconName, KV, Loading, Section, toast } from "@/src/components/ui";
import { makeStyles } from "@/src/theme";
import { queryClient } from "@/src/query-client";

const ACTIONS: { a: string; label: string; icon: IconName; variant: any; desc: string }[] = [
  { a: "breach", label: "Simulate geofence breach", icon: "vector-polygon", variant: "danger", desc: "VRD-EV-001 drives out of Plot A1 (confirmed after 2 points)" },
  { a: "overspeed", label: "Simulate overspeed", icon: "speedometer", variant: "warning", desc: "VRD-EV-001 at 24 km/h for ~20 s" },
  { a: "wire_cut", label: "Simulate wire-cut", icon: "power-plug-off", variant: "danger", desc: "Tracker main power disconnected" },
  { a: "tow", label: "Simulate tow", icon: "tow-truck", variant: "danger", desc: "VRD-EV-002 moves with ignition OFF + vibration" },
  { a: "low_battery", label: "Simulate low battery", icon: "battery-alert", variant: "warning", desc: "VRD-EV-001 traction SoC drops to 14%" },
  { a: "offline", label: "Simulate device offline", icon: "wifi-off", variant: "warning", desc: "VRD-EV-001 stops reporting (alert after ~60 s)" },
];

export default function SimulatorScreen() {
  const s = useStyles();
  const q = useQuery({ queryKey: ["sim"], queryFn: () => api<any>("/simulator"), refetchInterval: 5000 });
  const run = useMutation({
    mutationFn: (a: string) => api(`/simulator/${a}`, { method: "POST" }),
    onSuccess: (_r, a) => { toast(`Simulator: ${a.replace("_", " ")}`); queryClient.invalidateQueries({ queryKey: ["sim"] }); queryClient.invalidateQueries({ queryKey: ["dashboard"] }); },
    onError: (e: any) => toast(e.message, "error"),
  });
  const st = q.data?.state;
  return (
    <View style={s.root}>
      <AppHeader title="Simulator controls" back />
      <ScrollView contentContainerStyle={s.content}>
        {!q.data ? <Loading /> : (
          <>
            <Card>
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                <Badge testID="sim-enabled" label={q.data.enabled ? "SIMULATOR_MODE=true" : "SIMULATOR DISABLED"} tone={q.data.enabled ? "warning" : "neutral"} />
                <Badge testID="sim-running" label={st?.running ? "RUNNING · 5 s ticks" : "PAUSED"} tone={st?.running ? "success" : "neutral"} />
                <Badge testID="sim-scenario" label={`Scenario: ${st?.scenario ?? "normal"}`} tone={st?.scenario ? "error" : "brand"} />
              </View>
              <KV k="VRD-EV-001 SoC" v={`${st?.t1_soc?.toFixed(1)}%`} />
              <KV k="VRD-EV-003 charging SoC" v={`${st?.t3_soc?.toFixed(1)}%`} />
              <Text style={s.muted}>Every simulated packet goes through the same ingestion + alert engine used for live hardware.</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Btn testID="sim-start-button" style={{ flex: 1 }} icon="play" label="Start" disabled={st?.running} onPress={() => run.mutate("start")} />
                <Btn testID="sim-pause-button" style={{ flex: 1 }} variant="outline" icon="pause" label="Pause" disabled={!st?.running} onPress={() => run.mutate("pause")} />
              </View>
            </Card>
            <Section title="Scenarios">
              {ACTIONS.map((x) => (
                <Card key={x.a} style={{ gap: 6 }}>
                  <Btn testID={`sim-${x.a}-button`} variant={x.variant} icon={x.icon} label={x.label} loading={run.isPending && run.variables === x.a} onPress={() => run.mutate(x.a)} />
                  <Text style={s.muted}>{x.desc}</Text>
                </Card>
              ))}
              <Btn testID="sim-restore-button" icon="restore" label="Restore normal operation" onPress={() => run.mutate("restore")} />
            </Section>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 16, gap: 12, paddingBottom: 32, width: "100%", maxWidth: 720, alignSelf: "center" },
  muted: { color: c.muted, fontSize: 13 },
}));
