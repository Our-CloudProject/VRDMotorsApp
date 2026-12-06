import React, { useState } from "react";
import { Linking, Text } from "react-native";
import * as Location from "expo-location";
import { Btn, Sheet } from "@/src/components/ui";
import { useTheme } from "@/src/theme";

/** Contextual foreground-location permission with pre-permission explanation and Open Settings fallback. */
export function useLocationPermission(reason: string) {
  const { colors } = useTheme();
  const [sheet, setSheet] = useState<null | "ask" | "blocked">(null);
  const [resolver, setResolver] = useState<((ok: boolean) => void) | null>(null);

  const request = async (): Promise<boolean> => {
    const cur = await Location.getForegroundPermissionsAsync();
    if (cur.granted) return true;
    return new Promise((resolve) => {
      setResolver(() => resolve);
      setSheet(cur.canAskAgain ? "ask" : "blocked");
    });
  };

  const done = (ok: boolean) => { resolver?.(ok); setResolver(null); setSheet(null); };

  const ask = async () => {
    const r = await Location.requestForegroundPermissionsAsync();
    if (r.granted) return done(true);
    if (!r.canAskAgain) return setSheet("blocked");
    done(false);
  };

  const element = (
    <Sheet visible={!!sheet} onClose={() => done(false)} title={sheet === "blocked" ? "Location is turned off" : "Use your location?"} testID="location-permission-sheet">
      <Text style={{ color: colors.onSurfaceSecondary, fontSize: 15 }}>
        {sheet === "blocked" ? "Location permission was denied. Enable it in your phone settings to use this feature. Everything else keeps working." : reason}
      </Text>
      {sheet === "blocked"
        ? <Btn testID="open-settings-button" icon="cog" label="Open Settings" onPress={() => { Linking.openSettings(); done(false); }} />
        : <Btn testID="allow-location-button" icon="crosshairs-gps" label="Continue" onPress={ask} />}
      <Btn testID="location-not-now-button" variant="ghost" label="Not now" onPress={() => done(false)} />
    </Sheet>
  );
  return { request, element };
}
