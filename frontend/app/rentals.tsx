import React, { useState } from "react";
import { Linking, Text, View } from "react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { api, cachedGet, fileUrl } from "@/src/api";
import { useSession } from "@/src/auth";
import { AppHeader } from "@/src/components/AppHeader";
import { Badge, Btn, Card, Chips, Empty, Field, fmt, KV, Loading, money, Segmented, Sheet, toast } from "@/src/components/ui";
import { makeStyles } from "@/src/theme";
import { queryClient } from "@/src/query-client";

const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const blank = (s: any) => ({ customer_name: "", customer_phone: "", tractor_id: "trk_001", operator_id: null, start_date: today(), end_date: today(),
  billing_method: "hourly", hourly_rate: s?.hourly_rate ?? 800, per_acre_rate: s?.per_acre_rate ?? 1500, billable_quantity: 0, quantity_basis: "manual",
  discount: 0, additional_charges: 0, payment_status: "pending" });
const num = (v: string) => parseFloat(v) || 0;
const statusTone = (s: string) => (s === "finalized" ? "success" : s === "reviewed" ? "info" : "warning") as any;

export default function RentalsScreen() {
  const s = useStyles();
  const { me } = useSession();
  const owner = me?.user.role === "owner";
  const q = useQuery({ queryKey: ["rentals"], queryFn: () => cachedGet<any[]>("rentals", "/rentals") });
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => cachedGet<any>("dashboard", "/dashboard"), enabled: owner });
  const users = useQuery({ queryKey: ["users"], queryFn: () => api<any[]>("/users"), enabled: owner });
  const [form, setForm] = useState<any | null>(null);
  const [guest, setGuest] = useState<any | null>(null);
  const inv = () => queryClient.invalidateQueries({ queryKey: ["rentals"] });

  const save = useMutation({
    mutationFn: (f: any) => api(f.id ? `/rentals/${f.id}` : "/rentals", { method: f.id ? "PUT" : "POST", body: f }),
    onSuccess: () => { toast("Rental saved"); setForm(null); inv(); },
    onError: (e: any) => toast(e.message, "error"),
  });
  const act = useMutation({
    mutationFn: ({ id, a }: { id: string; a: string }) => api(a === "guest" ? `/rentals/${id}/guest-link` : `/rentals/${id}/${a}`, { method: "POST", body: a === "guest" ? { hours: 72 } : undefined }),
    onSuccess: (r: any, v) => {
      if (v.a === "guest") setGuest({ ...r, rental: q.data?.find((x) => x.id === v.id) });
      else toast(v.a === "compute" ? "Quantity calculated from telemetry (estimated)" : v.a === "review" ? "Marked as reviewed" : `Invoice ${r.invoice_no} finalized`);
      inv();
    },
    onError: (e: any) => toast(e.message, "error"),
  });
  const revoke = useMutation({
    mutationFn: (token: string) => api(`/guest-links/${token}`, { method: "DELETE" }),
    onSuccess: () => { toast("Guest link revoked"); setGuest(null); },
  });

  const guestUrl = (tok: string) => `${process.env.EXPO_PUBLIC_BACKEND_URL}/guest/${tok}`;
  const whatsapp = (r: any, link?: string) => {
    const msg = `VRDMotors rental invoice ${r.invoice_no ?? "(draft)"}\nCustomer: ${r.customer_name}\nPeriod: ${r.start_date} to ${r.end_date}\nQuantity: ${r.billable_quantity} ${r.billing_method === "hourly" ? "hours" : "acres"} (${r.quantity_basis})\nTotal: ${money(r.total)}\nPayment: ${r.payment_status}${link ? `\nWork summary: ${link}` : ""}`;
    Linking.openURL(`https://wa.me/${r.customer_phone.replace(/\D/g, "")}?text=${encodeURIComponent(msg)}`);
  };

  if (form) {
    const set = (p: any) => setForm({ ...form, ...p });
    const total = Math.max(0, (form.billing_method === "hourly" ? form.hourly_rate : form.per_acre_rate) * form.billable_quantity - form.discount + form.additional_charges);
    return (
      <View style={s.root}>
        <AppHeader title={form.id ? "Edit rental" : "New rental"} back />
        <KeyboardAwareScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" bottomOffset={24}>
          <Card testID="rental-form">
            <Field label="Customer name" testID="rental-customer-name" value={form.customer_name} onChangeText={(v) => set({ customer_name: v })} />
            <Field label="Customer phone (+91)" testID="rental-customer-phone" keyboardType="phone-pad" value={form.customer_phone} onChangeText={(v) => set({ customer_phone: v })} />
            <Text style={s.label}>Tractor</Text>
            <Chips testIDPrefix="rental-tractor" value={form.tractor_id} onChange={(k) => set({ tractor_id: k })} items={(dash.data?.tractors ?? []).map((x: any) => ({ key: x.id, label: x.name }))} />
            <Text style={s.label}>Operator</Text>
            <Chips testIDPrefix="rental-operator" value={form.operator_id ?? "none"} onChange={(k) => set({ operator_id: k === "none" ? null : k })}
              items={[{ key: "none", label: "None" }, ...(users.data ?? []).filter((u) => u.role === "operator").map((u) => ({ key: u.id, label: u.name }))]} />
            <View style={s.row}>
              <Field label="Start date (YYYY-MM-DD)" testID="rental-start-date" value={form.start_date} onChangeText={(v) => set({ start_date: v })} />
              <Field label="End date (YYYY-MM-DD)" testID="rental-end-date" value={form.end_date} onChangeText={(v) => set({ end_date: v })} />
            </View>
            <Segmented testIDPrefix="rental-method" value={form.billing_method} onChange={(k) => set({ billing_method: k })} items={[{ key: "hourly", label: "Hourly" }, { key: "per_acre", label: "Per acre" }]} />
            <View style={s.row}>
              <Field label="Hourly rate (₹)" testID="rental-hourly-rate" keyboardType="decimal-pad" value={String(form.hourly_rate)} onChangeText={(v) => set({ hourly_rate: num(v) })} />
              <Field label="Per-acre rate (₹)" testID="rental-acre-rate" keyboardType="decimal-pad" value={String(form.per_acre_rate)} onChangeText={(v) => set({ per_acre_rate: num(v) })} />
            </View>
            <View style={s.row}>
              <Field label={`Billable ${form.billing_method === "hourly" ? "hours" : "acres"}`} testID="rental-quantity" keyboardType="decimal-pad" value={String(form.billable_quantity)} onChangeText={(v) => set({ billable_quantity: num(v), quantity_basis: "manual" })} />
              <Field label="Discount (₹)" testID="rental-discount" keyboardType="decimal-pad" value={String(form.discount)} onChangeText={(v) => set({ discount: num(v) })} />
              <Field label="Additional (₹)" testID="rental-additional" keyboardType="decimal-pad" value={String(form.additional_charges)} onChangeText={(v) => set({ additional_charges: num(v) })} />
            </View>
            <Text style={s.label}>Payment status</Text>
            <Chips testIDPrefix="rental-payment" value={form.payment_status} onChange={(k) => set({ payment_status: k })} items={[{ key: "pending", label: "Pending" }, { key: "partial", label: "Partial" }, { key: "paid", label: "Paid" }]} />
            <KV k="Calculated total" v={money(total)} testID="rental-form-total" />
            <Text style={s.muted}>Tip: save, then use “Calculate from telemetry” to fill the quantity (marked ESTIMATED).</Text>
            <Btn testID="save-rental-button" icon="content-save" label="Save rental" loading={save.isPending} onPress={() => save.mutate(form)} />
            <Btn testID="cancel-rental-button" variant="outline" label="Cancel" onPress={() => setForm(null)} />
          </Card>
        </KeyboardAwareScrollView>
      </View>
    );
  }

  return (
    <View style={s.root}>
      <AppHeader title="Rentals & invoices" back />
      <KeyboardAwareScrollView contentContainerStyle={s.content}>
        {owner && <Btn testID="new-rental-button" icon="plus" label="New rental" onPress={() => setForm(blank(me?.settings))} />}
        {q.isLoading && <Loading />}
        {(q.data ?? []).map((r) => (
          <Card key={r.id} testID={`rental-card-${r.id}`}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={[s.title, { flex: 1 }]}>{r.customer_name}</Text>
              <Badge testID={`rental-status-${r.id}`} label={r.status.toUpperCase()} tone={statusTone(r.status)} />
            </View>
            <KV k="Invoice no." v={r.invoice_no ?? "—"} testID={`rental-invoice-no-${r.id}`} />
            <KV k="Period" v={`${r.start_date} → ${r.end_date}`} />
            <KV k="Billing" v={`${r.billing_method === "hourly" ? "Hourly" : "Per acre"} @ ${money(r.rate)}`} />
            <KV k="Quantity" v={`${r.billable_quantity} ${r.billing_method === "hourly" ? "h" : "ac"} · ${r.quantity_basis.toUpperCase()}`} testID={`rental-qty-${r.id}`} />
            {r.work_summary && <KV k="Work summary" v={`${fmt(r.work_summary.working_h, 2)} h · ${fmt(r.work_summary.acres, 2)} ac (${r.work_summary.source})`} />}
            <KV k="Discount / extra" v={`-${money(r.discount)} / +${money(r.additional_charges)}`} />
            <KV k="Total" v={money(r.total)} testID={`rental-total-${r.id}`} />
            <KV k="Payment" v={r.payment_status.toUpperCase()} />
            <View style={s.actions}>
              {owner && r.status !== "finalized" && <Btn small testID={`rental-compute-${r.id}`} variant="outline" icon="calculator" label="Calculate from telemetry" onPress={() => act.mutate({ id: r.id, a: "compute" })} />}
              {owner && <Btn small testID={`rental-edit-${r.id}`} variant="outline" icon="pencil" label="Edit" onPress={() => setForm({ ...r })} />}
              {owner && r.status === "draft" && <Btn small testID={`rental-review-${r.id}`} variant="info" icon="eye-check" label="Mark reviewed" onPress={() => act.mutate({ id: r.id, a: "review" })} />}
              {owner && r.status === "reviewed" && <Btn small testID={`rental-finalize-${r.id}`} icon="check-decagram" label="Finalize invoice" onPress={() => act.mutate({ id: r.id, a: "finalize" })} />}
              <Btn small testID={`rental-pdf-${r.id}`} variant="outline" icon="file-pdf-box" label="Download PDF" onPress={async () => Linking.openURL(await fileUrl(`/rentals/${r.id}/invoice.pdf`))} />
              {owner && <Btn small testID={`rental-whatsapp-${r.id}`} variant="outline" icon="whatsapp" label="Share on WhatsApp" onPress={() => whatsapp(r)} />}
              {owner && <Btn small testID={`rental-guest-${r.id}`} variant="outline" icon="link-variant" label="Guest link" onPress={() => act.mutate({ id: r.id, a: "guest" })} />}
            </View>
          </Card>
        ))}
        {q.data && !q.data.length && <Empty text="No rentals yet" />}
      </KeyboardAwareScrollView>
      <Sheet visible={!!guest} onClose={() => setGuest(null)} title="Guest link created" testID="guest-link-sheet">
        <Text style={s.muted}>Read-only work summary. Expires {guest && new Date(guest.expires_at).toLocaleString()}.</Text>
        <Text selectable testID="guest-link-url" style={s.title}>{guest && guestUrl(guest.token)}</Text>
        <Btn testID="guest-open-button" variant="outline" icon="open-in-new" label="Open" onPress={() => Linking.openURL(guestUrl(guest.token))} />
        <Btn testID="guest-whatsapp-button" icon="whatsapp" label="Share on WhatsApp" onPress={() => whatsapp(guest.rental, guestUrl(guest.token))} />
        <Btn testID="guest-revoke-button" variant="danger" icon="link-off" label="Revoke link" loading={revoke.isPending} onPress={() => revoke.mutate(guest.token)} />
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 16, gap: 12, paddingBottom: 32, width: "100%", maxWidth: 900, alignSelf: "center" },
  title: { fontWeight: "800", fontSize: 17, color: c.onSurface },
  label: { fontWeight: "700", fontSize: 13, color: c.onSurfaceTertiary },
  muted: { color: c.muted, fontSize: 13 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  actions: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
}));
