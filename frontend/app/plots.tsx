import React, { useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import * as Location from "expo-location";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { api, cachedGet } from "@/src/api";
import { useSession } from "@/src/auth";
import { AppHeader } from "@/src/components/AppHeader";
import FleetMap from "@/src/components/FleetMap";
import { Badge, Btn, Card, Chips, Empty, Field, fmt, KV, Loading, Section, Sheet, toast } from "@/src/components/ui";
import { useIsWide } from "@/src/navigation";
import { makeStyles } from "@/src/theme";
import { usePrefs } from "@/src/prefs";
import { queryClient } from "@/src/query-client";
import { useLocationPermission } from "@/src/useLocationPermission";

type Plot = { id?: string; name: string; crop_type: string; farm_id?: string | null; coords: number[][]; assigned_tractor_id?: string | null;
  speed_limit_kmh: number; alert_on_entry: boolean; alert_on_exit: boolean; implement_width_m: number; area_acres?: number; area_hectares?: number };

const R = 6371008.8;
function areaM2(c: number[][]) {
  if (c.length < 3) return 0;
  const lat0 = c.reduce((a, p) => a + p[0], 0) / c.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const xy = c.map(([la, ln]) => [((ln * Math.PI) / 180) * R * k, ((la * Math.PI) / 180) * R]);
  let s = 0;
  xy.forEach((p, i) => { const q = xy[(i + 1) % xy.length]; s += p[0] * q[1] - q[0] * p[1]; });
  return Math.abs(s / 2);
}
const dist = (a: number[], b: number[]) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180));

export default function PlotsScreen() {
  const s = useStyles();
  const wide = useIsWide();
  const { me } = useSession();
  const { layer } = usePrefs();
  const owner = me?.user.role === "owner";
  const plots = useQuery({ queryKey: ["plots"], queryFn: () => cachedGet<Plot[]>("plots", "/plots") });
  const farms = useQuery({ queryKey: ["farms"], queryFn: () => cachedGet<any[]>("farms", "/farms") });
  const trs = useQuery({ queryKey: ["dashboard"], queryFn: () => cachedGet<any>("dashboard", "/dashboard") });
  const [edit, setEdit] = useState<Plot | null>(null);
  const [del, setDel] = useState<Plot | null>(null);
  const [walking, setWalking] = useState(false);
  const watch = useRef<Location.LocationSubscription | null>(null);
  const loc = useLocationPermission("Walk the field boundary with your phone and we will record the perimeter points from your GPS.");
  useEffect(() => () => watch.current?.remove(), []);

  const save = useMutation({
    mutationFn: (p: Plot) => api(p.id ? `/plots/${p.id}` : "/plots", { method: p.id ? "PUT" : "POST", body: p }),
    onSuccess: () => { toast("Plot saved"); setEdit(null); queryClient.invalidateQueries({ queryKey: ["plots"] }); queryClient.invalidateQueries({ queryKey: ["dashboard"] }); },
    onError: (e: any) => toast(e.message, "error"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/plots/${id}`, { method: "DELETE" }),
    onSuccess: () => { toast("Plot deleted"); setDel(null); setEdit(null); queryClient.invalidateQueries({ queryKey: ["plots"] }); },
    onError: (e: any) => toast(e.message, "error"),
  });

  const startWalk = async () => {
    if (!(await loc.request())) return;
    setWalking(true);
    watch.current = await Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 3 }, (p) => {
      const pt = [p.coords.latitude, p.coords.longitude];
      setEdit((e) => (e && (!e.coords.length || dist(e.coords[e.coords.length - 1], pt) > 2.5) ? { ...e, coords: [...e.coords, pt] } : e));
    });
  };
  const stopWalk = () => { watch.current?.remove(); watch.current = null; setWalking(false); };

  const list = plots.data ?? [];
  const mapData = useMemo(() => ({
    layer, fit: "plots" as const, fitKey: edit ? `edit-${edit.id ?? "new"}` : `list-${list.length}`,
    plots: list.filter((p) => !edit || p.id !== edit.id).map((p) => ({ id: p.id!, name: p.name, coords: p.coords })),
    draft: edit?.coords ?? [],
  }), [list, edit, layer]);

  const a = edit ? areaM2(edit.coords) : 0;
  const tractorItems = [{ key: "none", label: "None" }, ...(trs.data?.tractors ?? []).map((x: any) => ({ key: x.id, label: x.name }))];
  return (
    <View style={s.root}>
      <AppHeader title="Farm plots & geofences" back />
      <View style={[{ flex: 1 }, wide && { flexDirection: "row" }]}>
        <FleetMap testID="plots-map" data={mapData} style={wide ? { flex: 1.3 } : { height: 320 }}
          onEvent={(e) => {
            if (e.type === "click" && edit && !walking) setEdit({ ...edit, coords: [...edit.coords, [e.lat!, e.lng!]] });
            if (e.type === "plot" && !edit) { const p = list.find((x) => x.id === e.id); if (p && owner) setEdit({ ...p }); }
          }} />
        <KeyboardAwareScrollView style={{ flex: 1 }} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" bottomOffset={24}>
          {!edit ? (
            <>
              {owner && <Btn testID="new-plot-button" icon="vector-polygon" label="Create new plot" onPress={() => setEdit({ name: "", crop_type: "", coords: [], speed_limit_kmh: 12, alert_on_entry: true, alert_on_exit: true, implement_width_m: 1.8, farm_id: farms.data?.[0]?.id, assigned_tractor_id: null })} />}
              {plots.isLoading && <Loading />}
              {list.map((p) => (
                <Card key={p.id} testID={`plot-card-${p.id}`}>
                  <Text style={s.title}>{p.name}</Text>
                  <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                    <Badge label={`${fmt(p.area_acres, 2)} acres`} tone="brand" />
                    <Badge label={`${fmt(p.area_hectares, 2)} ha`} tone="neutral" />
                    {p.crop_type ? <Badge label={p.crop_type} tone="neutral" /> : null}
                  </View>
                  <KV k="Assigned tractor" v={(trs.data?.tractors ?? []).find((x: any) => x.id === p.assigned_tractor_id)?.name ?? "—"} />
                  <KV k="Field speed limit" v={`${p.speed_limit_kmh} km/h`} />
                  <KV k="Geofence alerts" v={`${p.alert_on_entry ? "Entry" : ""}${p.alert_on_entry && p.alert_on_exit ? " + " : ""}${p.alert_on_exit ? "Exit" : ""}` || "Off"} />
                  {owner && <Btn testID={`edit-plot-${p.id}`} variant="outline" small icon="pencil" label="Edit" onPress={() => setEdit({ ...p })} />}
                </Card>
              ))}
              {!plots.isLoading && !list.length && <Empty text="No plots yet" />}
            </>
          ) : (
            <Section title={edit.id ? "Edit plot" : "New plot"} testID="plot-editor">
              <Card>
                <Text style={s.muted}>Tap the map to add boundary points, or walk the perimeter with your phone GPS.</Text>
                <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                  <Badge testID="plot-point-count" label={`${edit.coords.length} points`} tone="neutral" />
                  <Badge testID="plot-area-preview" label={`${(a / 4046.856).toFixed(2)} ac · ${(a / 10000).toFixed(2)} ha`} tone="brand" />
                </View>
                <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                  <Btn small testID="undo-point-button" variant="outline" icon="undo" label="Undo" disabled={!edit.coords.length} onPress={() => setEdit({ ...edit, coords: edit.coords.slice(0, -1) })} />
                  <Btn small testID="clear-points-button" variant="outline" icon="eraser" label="Clear" onPress={() => setEdit({ ...edit, coords: [] })} />
                  {walking
                    ? <Btn small testID="stop-walk-button" variant="warning" icon="stop" label="Stop walking" onPress={stopWalk} />
                    : <Btn small testID="walk-perimeter-button" variant="outline" icon="walk" label="Walk perimeter" onPress={startWalk} />}
                </View>
                <Field label="Plot name" testID="plot-name-input" value={edit.name} onChangeText={(v) => setEdit({ ...edit, name: v })} placeholder="Plot B2 – Sugarcane" />
                <Field label="Crop type" testID="plot-crop-input" value={edit.crop_type} onChangeText={(v) => setEdit({ ...edit, crop_type: v })} placeholder="Onion" />
                <Text style={s.label}>Farm</Text>
                <Chips testIDPrefix="plot-farm" value={edit.farm_id ?? ""} onChange={(k) => setEdit({ ...edit, farm_id: k })} items={(farms.data ?? []).map((f: any) => ({ key: f.id, label: f.name }))} />
                <Text style={s.label}>Assigned tractor</Text>
                <Chips testIDPrefix="plot-tractor" value={edit.assigned_tractor_id ?? "none"} onChange={(k) => setEdit({ ...edit, assigned_tractor_id: k === "none" ? null : k })} items={tractorItems} />
                <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                  <Field label="Speed limit (km/h)" testID="plot-speed-input" keyboardType="decimal-pad" value={String(edit.speed_limit_kmh)} onChangeText={(v) => setEdit({ ...edit, speed_limit_kmh: parseFloat(v) || 0 })} />
                  <Field label="Implement width (m)" testID="plot-width-input" keyboardType="decimal-pad" value={String(edit.implement_width_m)} onChangeText={(v) => setEdit({ ...edit, implement_width_m: parseFloat(v) || 1.8 })} />
                </View>
                <Text style={s.label}>Geofence alerts</Text>
                <Chips testIDPrefix="plot-alerts" value={edit.alert_on_entry && edit.alert_on_exit ? "both" : edit.alert_on_exit ? "exit" : edit.alert_on_entry ? "entry" : "off"}
                  onChange={(k) => setEdit({ ...edit, alert_on_entry: k === "both" || k === "entry", alert_on_exit: k === "both" || k === "exit" })}
                  items={[{ key: "both", label: "Entry + exit" }, { key: "exit", label: "Exit only" }, { key: "entry", label: "Entry only" }, { key: "off", label: "Off" }]} />
                <Text style={s.muted}>Boundary tolerance and breach confirmation points are set in Settings to avoid false alerts from GPS drift.</Text>
                <Btn testID="save-plot-button" icon="content-save" label="Save plot" loading={save.isPending} disabled={edit.coords.length < 3 || edit.name.length < 2} onPress={() => save.mutate(edit)} />
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Btn testID="cancel-plot-button" style={{ flex: 1 }} variant="outline" label="Cancel" onPress={() => { stopWalk(); setEdit(null); }} />
                  {edit.id && <Btn testID="delete-plot-button" style={{ flex: 1 }} variant="danger" icon="delete" label="Delete" onPress={() => setDel(edit)} />}
                </View>
              </Card>
            </Section>
          )}
        </KeyboardAwareScrollView>
      </View>
      <Sheet visible={!!del} onClose={() => setDel(null)} title={`Delete ${del?.name}?`} testID="delete-plot-sheet">
        <Text style={s.muted}>The geofence and its alerts stop immediately. Historical telemetry is kept.</Text>
        <Btn testID="confirm-delete-plot-button" variant="danger" label="Delete plot" loading={remove.isPending} onPress={() => remove.mutate(del!.id!)} />
      </Sheet>
      {loc.element}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  title: { fontWeight: "800", fontSize: 17, color: c.onSurface },
  label: { fontWeight: "700", fontSize: 13, color: c.onSurfaceTertiary },
  muted: { color: c.muted, fontSize: 13 },
}));
