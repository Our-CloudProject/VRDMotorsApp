import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleProp, Text, TextInput, View, ViewStyle } from "react-native";
import { MaterialDesignIcons } from "@react-native-vector-icons/material-design-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeInDown } from "react-native-reanimated";
import { makeStyles, statusColor, ThemeColors, useTheme } from "@/src/theme";
import { useT } from "@/src/i18n";
import { createStore } from "@/src/prefs";

export const Icon = MaterialDesignIcons;
export type IconName = React.ComponentProps<typeof MaterialDesignIcons>["name"];

export function Emblem({ size = 40 }: { size?: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: colors.brandPrimary, alignItems: "center", justifyContent: "center" }}>
      <Icon name="tractor-variant" size={size * 0.58} color={colors.onBrandPrimary} />
      <View style={{ position: "absolute", right: -3, top: -3, backgroundColor: colors.brandSecondary, borderRadius: 10, padding: 1, borderWidth: 2, borderColor: colors.surfaceSecondary }}>
        <Icon name="lightning-bolt" size={size * 0.26} color={colors.onBrandSecondary} />
      </View>
    </View>
  );
}

export function Card({ children, style, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const s = useStyles();
  return <Animated.View entering={FadeInDown.duration(300)} testID={testID} style={[s.card, style]}>{children}</Animated.View>;
}

type BtnVariant = "primary" | "outline" | "danger" | "ghost" | "info" | "warning";
export function Btn({ label, icon, onPress, variant = "primary", disabled, loading, testID, small, style }: {
  label: string; icon?: IconName; onPress?: () => void; variant?: BtnVariant; disabled?: boolean; loading?: boolean; testID?: string; small?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const map: Record<BtnVariant, [string, string, string]> = {
    primary: [colors.brandPrimary, colors.onBrandPrimary, colors.brandPrimary],
    outline: [colors.surfaceSecondary, colors.brandPrimary, colors.borderStrong],
    danger: [colors.error, colors.onError, colors.error],
    info: [colors.info, colors.onInfo, colors.info],
    warning: [colors.warning, colors.onWarning, colors.warning],
    ghost: ["transparent", colors.brandPrimary, "transparent"],
  };
  const [bg, fg, bd] = map[variant];
  return (
    <Pressable testID={testID} disabled={disabled || loading} onPress={onPress}
      style={({ pressed }) => [{ minHeight: small ? 40 : 48, paddingHorizontal: small ? 12 : 16, borderRadius: 12, backgroundColor: bg, borderWidth: 1.5, borderColor: bd,
        flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: disabled ? 0.45 : pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] }, style]}>
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={small ? 18 : 20} color={fg} /> : null}
      <Text style={{ color: fg, fontWeight: "700", fontSize: small ? 14 : 15 }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export type Tone = "success" | "warning" | "error" | "info" | "offline" | "brand" | "neutral";
const toneColors = (c: ThemeColors, t: Tone): [string, string] => ({
  success: [c.success, c.onSuccess], warning: [c.warning, c.onWarning], error: [c.error, c.onError], info: [c.info, c.onInfo],
  offline: [c.offline, c.onOffline], brand: [c.brandTertiary, c.onBrandTertiary], neutral: [c.surfaceTertiary, c.onSurfaceTertiary],
}[t] as [string, string]);

export function Badge({ label, tone = "neutral", testID, icon }: { label: string; tone?: Tone; testID?: string; icon?: IconName }) {
  const { colors } = useTheme();
  const [bg, fg] = toneColors(colors, tone);
  return (
    <View testID={testID} style={{ backgroundColor: bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start" }}>
      {icon && <Icon name={icon} size={12} color={fg} />}
      <Text style={{ color: fg, fontSize: 11, fontWeight: "800", letterSpacing: 0.4 }}>{label}</Text>
    </View>
  );
}

export function StatusPill({ status, testID }: { status: string; testID?: string }) {
  const { colors } = useTheme();
  const t = useT();
  const c = statusColor(colors, status);
  const label = ({ working: t("working"), idle: t("idle"), parked: t("parked"), charging: t("charging"), critical: t("critical"), offline: t("offline") } as Record<string, string>)[status] ?? t("unknown");
  return (
    <View testID={testID} style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, alignSelf: "flex-start" }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: "#FFFFFF" }} />
      <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 12 }}>{label.toUpperCase()}</Text>
    </View>
  );
}

export function Metric({ label, value, unit, testID, tone, icon }: { label: string; value: string | number; unit?: string; testID?: string; tone?: string; icon?: IconName }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.metric} testID={testID}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {icon && <Icon name={icon} size={16} color={tone ?? colors.muted} />}
        <Text style={s.metricLabel} numberOfLines={2}>{label}</Text>
      </View>
      <Text style={[s.metricValue, tone ? { color: tone } : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {value}{unit ? <Text style={s.metricUnit}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

export function Section({ title, right, children, testID }: { title: string; right?: React.ReactNode; children?: React.ReactNode; testID?: string }) {
  const s = useStyles();
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 32 }}>
        <Text style={s.section}>{title}</Text>
        {right}
      </View>
      {children}
    </View>
  );
}

export function Chips({ items, value, onChange, testIDPrefix }: { items: { key: string; label: string }[]; value: string; onChange: (k: string) => void; testIDPrefix: string }) {
  const { colors } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, height: 52 }} contentContainerStyle={{ gap: 8, alignItems: "center", paddingRight: 16 }}>
      {items.map((it) => {
        const on = it.key === value;
        return (
          <Pressable key={it.key} testID={`${testIDPrefix}-${it.key}`} onPress={() => onChange(it.key)}
            style={{ height: 40, flexShrink: 0, paddingHorizontal: 14, borderRadius: 20, justifyContent: "center", borderWidth: 1.5,
              backgroundColor: on ? colors.brandPrimary : colors.surfaceSecondary, borderColor: on ? colors.brandPrimary : colors.border }}>
            <Text style={{ color: on ? colors.onBrandPrimary : colors.onSurfaceSecondary, fontWeight: "600", fontSize: 14 }}>{it.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Field({ label, testID, ...p }: { label: string; testID?: string } & React.ComponentProps<typeof TextInput>) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={{ gap: 6, flex: 1, minWidth: 140 }}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput testID={testID} placeholderTextColor={colors.muted} {...p} style={[s.input, p.multiline ? { minHeight: 80, textAlignVertical: "top" } : null]} />
    </View>
  );
}

export function Segmented({ items, value, onChange, testIDPrefix }: { items: { key: string; label: string }[]; value: string; onChange: (k: string) => void; testIDPrefix: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", backgroundColor: colors.surfaceTertiary, borderRadius: 12, padding: 4, gap: 4 }}>
      {items.map((it) => {
        const on = it.key === value;
        return (
          <Pressable key={it.key} testID={`${testIDPrefix}-${it.key}`} onPress={() => onChange(it.key)}
            style={{ flex: 1, minHeight: 44, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: on ? colors.surfaceSecondary : "transparent" }}>
            <Text style={{ fontWeight: "700", color: on ? colors.brandPrimary : colors.onSurfaceTertiary, fontSize: 14 }}>{it.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Sheet({ visible, onClose, title, children, testID }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode; testID?: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)" }} onPress={onClose} />
      <View testID={testID} style={{ backgroundColor: colors.surfaceSecondary, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: insets.bottom + 20, maxHeight: "85%", gap: 12, width: "100%", maxWidth: 720, alignSelf: "center" }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={{ fontSize: 20, fontWeight: "800", color: colors.onSurface, flex: 1 }}>{title}</Text>
          <Pressable testID="sheet-close-button" onPress={onClose} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
            <Icon name="close" size={24} color={colors.muted} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      </View>
    </Modal>
  );
}

const toastStore = createStore<{ msg: string | null; tone: Tone; n: number }>({ msg: null, tone: "success", n: 0 });
export const toast = (msg: string, tone: Tone = "success") => toastStore.set({ msg, tone, n: toastStore.get().n + 1 });

export function ToastHost() {
  const st = useSyncExternalStore(toastStore.subscribe, toastStore.get, toastStore.get);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [show, setShow] = useState(false);
  const timer = useRef<any>(null);
  useEffect(() => {
    if (!st.msg) return;
    setShow(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setShow(false), 3500);
  }, [st.n, st.msg]);
  if (!show || !st.msg) return null;
  const [bg, fg] = st.tone === "neutral" || st.tone === "brand" ? [colors.surfaceInverse, colors.onSurfaceInverse] : toneColors(colors, st.tone);
  return (
    <Animated.View entering={FadeInDown} pointerEvents="none" style={{ position: "absolute", top: insets.top + 12, left: 16, right: 16, alignItems: "center" }}>
      <View testID="toast-message" style={{ backgroundColor: bg, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, maxWidth: 560, shadowColor: colors.shadow, shadowOpacity: 0.25, shadowRadius: 8, elevation: 6 }}>
        <Text style={{ color: fg, fontWeight: "700", fontSize: 14 }}>{st.msg}</Text>
      </View>
    </Animated.View>
  );
}

export function Empty({ icon = "information-outline", text, testID }: { icon?: IconName; text: string; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={{ alignItems: "center", padding: 24, gap: 8 }}>
      <Icon name={icon} size={36} color={colors.muted} />
      <Text style={{ color: colors.muted, textAlign: "center", fontSize: 14 }}>{text}</Text>
    </View>
  );
}

export function KV({ k, v, testID, tone }: { k: string; v: React.ReactNode; testID?: string; tone?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.divider, gap: 12 }}>
      <Text style={{ color: colors.muted, fontSize: 14 }}>{k}</Text>
      <Text testID={testID} style={{ color: tone ?? colors.onSurface, fontWeight: "700", fontSize: 14, flexShrink: 1, textAlign: "right" }}>{v}</Text>
    </View>
  );
}

export function Loading() {
  const { colors } = useTheme();
  return <View style={{ padding: 32, alignItems: "center" }}><ActivityIndicator size="large" color={colors.brandPrimary} /></View>;
}

export const fmt = (v: number | null | undefined, d = 1, unit = "", na = "Not Available") =>
  v === null || v === undefined || Number.isNaN(v) ? na : `${Number(v).toFixed(d)}${unit ? " " + unit : ""}`;

export function ago(iso?: string | null) {
  if (!iso) return "never";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${Math.round(s)}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

const TZ = { timeZone: "Asia/Kolkata" } as const;
export const ist = (v?: string | null) => (v ? `${new Date(v).toLocaleString("en-IN", { ...TZ, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} IST` : "—");
export const istT = (v: string) => new Date(v).toLocaleTimeString("en-IN", { ...TZ, hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const istHM = (v: string) => new Date(v).toLocaleTimeString("en-IN", { ...TZ, hour: "2-digit", minute: "2-digit" });
export const istD = (v: string) => new Date(v).toLocaleDateString("en-IN", { ...TZ, day: "2-digit", month: "short" });
export const inr = (v: number | null | undefined, na = "Not Available") =>
  v === null || v === undefined ? na : `${v < 0 ? "−" : ""}₹${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
export const co2t = (v: number | null | undefined, na = "Not Available") => (v === null || v === undefined ? na : `${v.toFixed(3)} t`);

export const money = (v: number) => `₹${Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.surfaceSecondary, borderRadius: 16, borderWidth: 1, borderColor: c.border, padding: 16, gap: 12,
    shadowColor: c.shadow, shadowOpacity: 0.05, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  metric: { flex: 1, minWidth: 140, backgroundColor: c.surfaceSecondary, borderRadius: 14, borderWidth: 1, borderColor: c.border, padding: 14, gap: 6 },
  metricLabel: { color: c.muted, fontSize: 13, fontWeight: "600", flexShrink: 1 },
  metricValue: { color: c.onSurface, fontSize: 26, fontWeight: "800" },
  metricUnit: { color: c.muted, fontSize: 14, fontWeight: "600" },
  section: { color: c.onSurface, fontSize: 18, fontWeight: "800" },
  fieldLabel: { color: c.onSurfaceTertiary, fontSize: 13, fontWeight: "700" },
  input: { minHeight: 48, borderWidth: 1.5, borderColor: c.border, borderRadius: 12, paddingHorizontal: 12, fontSize: 16, color: c.onSurface, backgroundColor: c.surfaceSecondary },
}));
