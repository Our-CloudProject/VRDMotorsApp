import React from "react";
import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, useNet } from "@/src/api";
import { useSession } from "@/src/auth";
import { useT } from "@/src/i18n";
import { makeStyles, useTheme } from "@/src/theme";
import { ago, Badge, Emblem, Icon } from "./ui";

export function useAuthConfig() {
  return useQuery({ queryKey: ["auth-config"], queryFn: () => api<{ demo_mode: boolean; simulator_mode: boolean }>("/auth/config"), staleTime: 60000 });
}

export function OfflineBanner() {
  const net = useNet();
  const t = useT();
  const { colors } = useTheme();
  if (net.online && !net.fromCache) return null;
  return (
    <View testID="offline-banner" style={{ backgroundColor: colors.warning, paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", gap: 8, alignItems: "center" }}>
      <Icon name="wifi-off" size={18} color={colors.onWarning} />
      <Text style={{ color: colors.onWarning, fontWeight: "700", flex: 1 }}>
        {t("offline")} — {t("lastSync")}: {net.lastSync ? new Date(net.lastSync).toLocaleTimeString() : "—"} ({ago(net.lastSync)}). Data shown may be stale.
      </Text>
    </View>
  );
}

export function AppHeader({ title, back }: { title: string; back?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useT();
  const net = useNet();
  const { me } = useSession();
  const cfg = useAuthConfig();
  const role = me?.user.role;
  const unread = useQuery({ queryKey: ["unread"], queryFn: () => api<{ count: number }>("/alerts/unread-count"), refetchInterval: 10000, enabled: !!me && role !== "customer" });
  return (
    <View style={[s.wrap, { paddingTop: insets.top + 8 }]}>
      <View style={s.row}>
        {back ? (
          <Pressable testID="header-back-button" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={s.iconBtn}>
            <Icon name="arrow-left" size={24} color={colors.onSurface} />
          </Pressable>
        ) : <Emblem size={40} />}
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={s.brand} numberOfLines={1}>VRDMotors</Text>
            {cfg.data?.simulator_mode && <Badge testID="demo-mode-badge" label={t("demoMode")} tone="warning" icon="flask-outline" />}
          </View>
          <Text style={s.title} numberOfLines={1} testID="screen-title">{title}</Text>
        </View>
        <View testID="connectivity-status" style={[s.dot, { backgroundColor: net.online ? colors.brandSecondary : colors.error }]} />
        {role !== "customer" && (
          <Pressable testID="header-bell-button" onPress={() => router.push("/(tabs)/alerts")} style={s.iconBtn}>
            <Icon name="bell-outline" size={24} color={colors.onSurface} />
            {!!unread.data?.count && (
              <View style={s.count}><Text testID="unread-count" style={s.countTxt}>{unread.data.count > 99 ? "99+" : unread.data.count}</Text></View>
            )}
          </Pressable>
        )}
        <Pressable testID="header-profile-button" onPress={() => router.push("/settings")} style={s.avatar}>
          <Text style={s.avatarTxt}>{(me?.user.name ?? "?").slice(0, 1)}</Text>
        </Pressable>
      </View>
      <OfflineBanner />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  wrap: { backgroundColor: c.surfaceSecondary, borderBottomWidth: 1, borderBottomColor: c.border },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 10 },
  brand: { color: c.brandPrimary, fontWeight: "900", fontSize: 13, letterSpacing: 0.5 },
  title: { color: c.onSurface, fontWeight: "800", fontSize: 20 },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  dot: { width: 10, height: 10, borderRadius: 5 },
  count: { position: "absolute", top: 4, right: 2, backgroundColor: c.error, borderRadius: 10, minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  countTxt: { color: c.onError, fontSize: 11, fontWeight: "800" },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  avatarTxt: { color: c.onBrandTertiary, fontWeight: "800", fontSize: 16 },
}));
