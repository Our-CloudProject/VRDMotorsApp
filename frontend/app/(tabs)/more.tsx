import React from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { useSession } from "@/src/auth";
import { AppHeader } from "@/src/components/AppHeader";
import { Badge, Btn, Card, Icon, IconName } from "@/src/components/ui";
import { makeStyles, useTheme } from "@/src/theme";
import { TKey, useT } from "@/src/i18n";

const ITEMS: { key: TKey; icon: IconName; path: string; roles: string[]; desc: string }[] = [
  { key: "plots", icon: "vector-polygon", path: "/plots", roles: ["owner", "operator"], desc: "Draw plots, geofence alerts, area" },
  { key: "rentals", icon: "receipt-text-outline", path: "/rentals", roles: ["owner", "customer"], desc: "Rental records, invoices, PDF, WhatsApp" },
  { key: "devices", icon: "chip", path: "/devices", roles: ["owner"], desc: "VRD Device Manager – onboarding & capabilities" },
  { key: "simulator", icon: "flask-outline", path: "/simulator", roles: ["owner"], desc: "Trigger breach, overspeed, wire-cut, tow…" },
  { key: "settings", icon: "cog-outline", path: "/settings", roles: ["owner", "operator", "customer"], desc: "Language, theme, thresholds, users" },
];

export default function More() {
  const s = useStyles();
  const t = useT();
  const { colors } = useTheme();
  const { me, logout } = useSession();
  const role = me?.user.role ?? "operator";
  return (
    <View style={s.root}>
      <AppHeader title={t("more")} />
      <ScrollView contentContainerStyle={s.content}>
        <Card>
          <Text style={s.name} testID="profile-name">{me?.user.name}</Text>
          <View style={{ flexDirection: "row", gap: 6 }}>
            <Badge testID="profile-role" label={role.toUpperCase()} tone="brand" />
            {me?.user.auth_provider === "demo" && <Badge label="DEMO ACCOUNT" tone="warning" />}
          </View>
          <Text style={s.muted}>{me?.org?.name} · {me?.user.phone}</Text>
        </Card>
        {ITEMS.filter((i) => i.roles.includes(role)).map((i) => (
          <Pressable key={i.key} testID={`more-${i.key}`} onPress={() => router.push(i.path as any)} style={({ pressed }) => [s.row, pressed && { opacity: 0.8 }]}>
            <View style={s.ic}><Icon name={i.icon} size={24} color={colors.onBrandTertiary} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.label}>{t(i.key)}</Text>
              <Text style={s.muted}>{i.desc}</Text>
            </View>
            <Icon name="chevron-right" size={24} color={colors.muted} />
          </Pressable>
        ))}
        <Btn testID="sign-out-button" variant="outline" icon="logout" label={t("signOut")} onPress={logout} />
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 16, gap: 10, paddingBottom: 24, width: "100%", maxWidth: 720, alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: c.surfaceSecondary, borderRadius: 16, padding: 14, minHeight: 64, borderWidth: 1, borderColor: c.border },
  ic: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  label: { fontWeight: "800", fontSize: 16, color: c.onSurface },
  name: { fontWeight: "900", fontSize: 20, color: c.onSurface },
  muted: { color: c.muted, fontSize: 13 },
}));
