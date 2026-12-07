import React from "react";
import { Platform } from "react-native";
import { Tabs } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { Icon } from "@/src/components/ui";
import { useIsWide, usesNativeTabs } from "@/src/navigation";
import { useTheme } from "@/src/theme";
import { useT } from "@/src/i18n";
import { useSession } from "@/src/auth";
import { useLiveUpdates } from "@/src/live";
import { registerForPush } from "@/src/push";

export default function TabsLayout() {
  const { colors } = useTheme();
  const t = useT();
  const wide = useIsWide();
  const { me } = useSession();
  const customer = me?.user.role === "customer";
  useLiveUpdates(!!me?.user.org_id && !customer);
  React.useEffect(() => { if (me?.user.org_id && !customer) registerForPush(); }, [me?.user.id, me?.user.org_id, customer]);

  if (usesNativeTabs) {
    return (
      <NativeTabs>
        <NativeTabs.Trigger name="index"><NativeTabs.Trigger.Icon sf="house.fill" /><NativeTabs.Trigger.Label>{t("home")}</NativeTabs.Trigger.Label></NativeTabs.Trigger>
        <NativeTabs.Trigger name="map" hidden={customer}><NativeTabs.Trigger.Icon sf="map.fill" /><NativeTabs.Trigger.Label>{t("map")}</NativeTabs.Trigger.Label></NativeTabs.Trigger>
        <NativeTabs.Trigger name="work" hidden={customer}><NativeTabs.Trigger.Icon sf="chart.bar.fill" /><NativeTabs.Trigger.Label>{t("work")}</NativeTabs.Trigger.Label></NativeTabs.Trigger>
        <NativeTabs.Trigger name="alerts" hidden={customer}><NativeTabs.Trigger.Icon sf="bell.fill" /><NativeTabs.Trigger.Label>{t("alerts")}</NativeTabs.Trigger.Label></NativeTabs.Trigger>
        <NativeTabs.Trigger name="more"><NativeTabs.Trigger.Icon sf="ellipsis.circle.fill" /><NativeTabs.Trigger.Label>{t("more")}</NativeTabs.Trigger.Label></NativeTabs.Trigger>
      </NativeTabs>
    );
  }

  const tab = (icon: any) => {
    const TabIcon = ({ color, focused }: { color: string; focused: boolean }) => <Icon name={focused ? icon : `${icon}-outline`} size={26} color={color} />;
    return TabIcon;
  };
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarPosition: wide ? "left" : "bottom",
        tabBarVariant: wide ? "material" : "uikit",
        tabBarLabelPosition: wide ? "beside-icon" : "below-icon",
        tabBarActiveTintColor: colors.brandPrimary,
        tabBarInactiveTintColor: colors.muted,
        tabBarActiveBackgroundColor: wide ? colors.brandTertiary : undefined,
        tabBarLabelStyle: { fontWeight: "700", fontSize: wide ? 15 : 12 },
        tabBarStyle: { backgroundColor: colors.surfaceSecondary, borderColor: colors.border, ...(Platform.OS === "web" && !wide ? { height: 64 } : {}), ...(wide ? { width: 220, paddingTop: 16 } : {}) },
        ...(wide ? {} : { tabBarItemStyle: { alignSelf: "center" } }),
      }}
    >
      <Tabs.Screen name="index" options={{ title: t("home"), tabBarIcon: tab("home"), tabBarButtonTestID: "tab-home" }} />
      <Tabs.Screen name="map" options={{ title: t("map"), tabBarIcon: tab("map"), href: customer ? null : undefined, tabBarButtonTestID: "tab-map" }} />
      <Tabs.Screen name="work" options={{ title: t("work"), tabBarIcon: tab("chart-box"), href: customer ? null : undefined, tabBarButtonTestID: "tab-work" }} />
      <Tabs.Screen name="alerts" options={{ title: t("alerts"), tabBarIcon: tab("bell"), href: customer ? null : undefined, tabBarButtonTestID: "tab-alerts" }} />
      <Tabs.Screen name="more" options={{ title: t("more"), tabBarIcon: tab("dots-horizontal-circle"), tabBarButtonTestID: "tab-more" }} />
    </Tabs>
  );
}
