import { QueryClientProvider } from "@tanstack/react-query";
import { Redirect, Stack, usePathname } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, LogBox, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { ErrorBoundary } from "@/src/components/error-boundary";
import { queryClient } from "@/src/query-client";
import ClerkAuthProvider from "@/src/auth/ClerkAuthProvider";
import { AuthProvider, useSession } from "@/src/auth";
import { ToastHost } from "@/src/components/ui";
import { loadPrefs } from "@/src/prefs";
import { useTheme } from "@/src/theme";

LogBox.ignoreAllLogs(true);

function AuthGate() {
  const { ready, signedIn } = useSession();
  const pathname = usePathname();
  const { colors } = useTheme();
  const isPublic = pathname === "/sign-in" || pathname.startsWith("/guest");
  if (!ready) return <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }}><ActivityIndicator color={colors.brandPrimary} size="large" /></View>;
  if (!signedIn && !isPublic) return <Redirect href="/sign-in" />;
  if (signedIn && pathname === "/sign-in") return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface } }} />;
}

export default function RootLayout() {
  useEffect(() => { loadPrefs(); }, []);
  return (
    <ClerkAuthProvider>
      <GestureHandlerRootView style={styles.root}>
        <ErrorBoundary>
          <QueryClientProvider client={queryClient}>
            <KeyboardProvider>
              <AuthProvider>
                <AuthGate />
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
