import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";
import { Badge, Btn, Card, Field, ist, KV, Section, toast } from "./ui";
import { useTheme } from "@/src/theme";
import { queryClient } from "@/src/query-client";

const FIELDS: [string, string][] = [
  ["diesel_lph", "Diesel tractor fuel use (L/h)"], ["diesel_price_inr", "Diesel price (₹/L)"], ["co2_kg_per_l", "Diesel CO₂ factor (kg/L)"],
  ["ev_kwh_per_h", "EV consumption (kWh/h)"], ["tariff_inr_per_kwh", "Electricity tariff (₹/kWh)"],
];
const OVERRIDE_KEYS = ["diesel_lph", "ev_kwh_per_h"];

export default function SustainSettings() {
  const { colors } = useTheme();
  const q = useQuery({ queryKey: ["sustain"], queryFn: () => api<any>("/sustainability") });
  const [vals, setVals] = useState<Record<string, string>>({});
  const [ov, setOv] = useState<Record<string, Record<string, string>>>({});
  useEffect(() => {
    if (!q.data) return;
    setVals(Object.fromEntries(Object.entries(q.data.current).map(([k, v]) => [k, String(v)])));
    setOv(Object.fromEntries(q.data.tractors.map((t: any) => [t.id, Object.fromEntries(OVERRIDE_KEYS.map((k) => [k, t.sustain_overrides?.[k] != null ? String(t.sustain_overrides[k]) : ""]))])));
  }, [q.data]);
  const done = () => { toast("Sustainability assumptions saved"); queryClient.invalidateQueries(); };
  const save = useMutation({
    mutationFn: () => api("/sustainability", { method: "PUT", body: { values: Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, parseFloat(v) || 0])) } }),
    onSuccess: done, onError: (e: any) => toast(e.message, "error"),
  });
  const saveOv = useMutation({
    mutationFn: (tid: string) => api(`/tractors/${tid}/sustainability`, { method: "PATCH", body: { values: ov[tid] } }),
    onSuccess: done, onError: (e: any) => toast(e.message, "error"),
  });
  if (!q.data) return null;
  return (
    <Section title="Sustainability & diesel comparison" testID="sustain-settings">
      <Card>
        <Badge label="EDITABLE ILLUSTRATIVE ASSUMPTIONS" tone="warning" />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {FIELDS.map(([k, label]) => (
            <Field key={k} label={`${label} · default ${q.data.defaults[k]}`} testID={`sustain-${k}`} keyboardType="decimal-pad" value={vals[k] ?? ""} onChangeText={(v) => setVals({ ...vals, [k]: v })} />
          ))}
        </View>
        <Text style={{ color: colors.muted, fontSize: 13 }}>{q.data.note} Changes apply from today; earlier reports keep the assumptions effective on their date.</Text>
        <Btn testID="save-sustain-button" icon="content-save" label="Save assumptions" loading={save.isPending} onPress={() => save.mutate()} />
        {q.data.history.slice(0, 3).map((h: any) => <KV key={h.effective_from} k={`Effective ${ist(h.effective_from)}`} v={`by ${h.set_by}`} />)}
      </Card>
      <Card>
        <Text style={{ fontWeight: "800", color: colors.onSurface }}>Tractor-specific overrides (blank = fleet default)</Text>
        {q.data.tractors.map((t: any) => (
          <View key={t.id} style={{ gap: 6 }}>
            <Text style={{ fontWeight: "700", color: colors.onSurfaceSecondary }}>{t.name}</Text>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
              {OVERRIDE_KEYS.map((k) => (
                <Field key={k} label={k === "diesel_lph" ? "Diesel L/h" : "EV kWh/h"} testID={`override-${t.id}-${k}`} keyboardType="decimal-pad"
                  value={ov[t.id]?.[k] ?? ""} onChangeText={(v) => setOv({ ...ov, [t.id]: { ...ov[t.id], [k]: v } })} />
              ))}
              <Btn small testID={`save-override-${t.id}`} variant="outline" label="Save" onPress={() => saveOv.mutate(t.id)} />
            </View>
          </View>
        ))}
      </Card>
    </Section>
  );
}
