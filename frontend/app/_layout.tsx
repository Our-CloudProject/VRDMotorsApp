import { QueryClientProvider } from "@tanstack/react-query";
import { Redirect, Stack, router, usePathname } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, LogBox, Platform, StyleSheet, Text, View } from "react-native";
import * as Notifications from "expo-notifications";
import { storage } from "@/src/utils/storage";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { ErrorBoundary } from "@/src/components/error-boundary";
import { queryClient } from "@/src/query-client";
import ClerkAuthProvider from "@/src/auth/ClerkAuthProvider";
import { AuthProvider, useSession } from "@/src/auth";
import { Btn, Sheet, ToastHost } from "@/src/components/ui";
import { loadPrefs } from "@/src/prefs";
import { useTheme } from "@/src/theme";

LogBox.ignoreAllLogs(true);

// Push notifications (native only). Channels are created at module scope so they exist before any push arrives.
if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}
if (Platform.OS === "android") {
  Notifications.setNotificationChannelAsync("default", { name: "General", importance: Notifications.AndroidImportance.DEFAULT });
  Notifications.setNotificationChannelAsync("critical_theft_alerts", {
    name: "Critical Theft Alerts", importance: Notifications.AndroidImportance.MAX, sound: "vrd_alarm.wav",
    vibrationPattern: [0, 400, 200, 400, 200, 600], lightColor: "#D32F2F", lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  Notifications.setNotificationChannelAsync("operational_updates", { name: "Operational Updates", importance: Notifications.AndroidImportance.DEFAULT });
}

// Deep link from a notification tap. If the user is signed out, AuthGate keeps it until sign-in completes.
let pendingLink: string | null = null;
function openNotificationLink(data: any) {
  const url: string | undefined = data?.deeplink || data?.action_url;
  if (!url) return;
  if (url.startsWith("http")) return Linking.openURL(url);
  pendingLink = url;
  router.push(url as any);
}

function useNotificationTaps() {
  useEffect(() => {
    if (Platform.OS === "web") return;
    const sub = Notifications.addNotificationResponseReceivedListener((r) => openNotificationLink(r.notification.request.content.data));
    Notifications.getLastNotificationResponseAsync().then((r) => { if (r) openNotificationLink(r.notification.request.content.data); });
    return () => sub.remove();
  }, []);
}

function PushNudge() {
  const [show, setShow] = useState(false);
  const { colors } = useTheme();
  const { signedIn } = useSession();
  useEffect(() => {
    if (Platform.OS === "web" || !signedIn) return;
    (async () => {
      const { status, canAskAgain } = await Notifications.getPermissionsAsync();
      if (status !== "denied" || canAskAgain) return;
      const last = await storage.getItem<string | null>("pushNudgeAt", null);
      if (last && Date.now() - Number(last) <= 7 * 86400000) return;
      setShow(true);
    })();
  }, [signedIn]);
  const done = async (settings: boolean) => { await storage.setItem("pushNudgeAt", String(Date.now())); setShow(false); if (settings) Linking.openSettings(); };
  return (
    <Sheet visible={show} onClose={() => done(false)} title="Turn on theft alerts" testID="push-nudge-sheet">
      <Text style={{ color: colors.onSurfaceSecondary, fontSize: 15 }}>Notifications are off, so geofence breach, wire-cut and tow alerts cannot reach this phone.</Text>
      <Btn testID="push-nudge-settings" icon="cog" label="Open Settings" onPress={() => done(true)} />
      <Btn testID="push-nudge-later" variant="ghost" label="Later" onPress={() => done(false)} />
    </Sheet>
  );
}

function AuthGate() {
  const { ready, signedIn } = useSession();
  const pathname = usePathname();
  const { colors } = useTheme();
  const isPublic = pathname === "/sign-in" || pathname.startsWith("/guest");
  if (!ready) return <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }}><ActivityIndicator color={colors.brandPrimary} size="large" /></View>;
  if (!signedIn && !isPublic) return <Redirect href="/sign-in" />;
  if (signedIn && pathname === "/sign-in") {
    const l = pendingLink;
    pendingLink = null;
    return <Redirect href={(l ?? "/") as any} />;
  }
  if (signedIn) pendingLink = null;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface } }} />;
}

export default function RootLayout() {
  useEffect(() => { loadPrefs(); }, []);
  useNotificationTaps();
  return (
    <ClerkAuthProvider>
      <GestureHandlerRootView style={styles.root}>
        <ErrorBoundary>
          <QueryClientProvider client={queryClient}>
            <KeyboardProvider>
              <AuthProvider>
                <AuthGate />
                <PushNudge />
                <ToastHost />
              </AuthProvider>
            </KeyboardProvider>
          </QueryClientProvider>
        </ErrorBoundary>
      </GestureHandlerRootView>
    </ClerkAuthProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
