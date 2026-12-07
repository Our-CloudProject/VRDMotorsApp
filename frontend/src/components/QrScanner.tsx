import React, { useState } from "react";
import { Linking, Modal, Text, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Btn } from "./ui";
import { useTheme } from "@/src/theme";

/** QR scanner for device onboarding with contextual camera permission handling. */
export default function QrScanner({ visible, onClose, onScan }: { visible: boolean; onClose: () => void; onScan: (data: string) => void }) {
  const [perm, request] = useCameraPermissions();
  const [asked, setAsked] = useState(false);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const granted = perm?.granted;
  const blocked = perm && !perm.granted && !perm.canAskAgain;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.surface, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12, paddingHorizontal: 16, gap: 12 }}>
        <Text style={{ fontSize: 20, fontWeight: "800", color: colors.onSurface }}>Scan device QR code</Text>
        {granted ? (
          <CameraView testID="qr-camera" style={{ flex: 1, borderRadius: 16 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={({ data }) => { onScan(data); onClose(); }} />
        ) : (
          <View style={{ flex: 1, justifyContent: "center", gap: 12 }}>
            <Text style={{ color: colors.onSurfaceSecondary, fontSize: 15 }}>
              {blocked ? "Camera permission is turned off. Enable it in Settings, or paste the QR payload manually." : "Allow the camera to scan the QR label on your VRD tracker. It is used only while this screen is open."}
            </Text>
            {blocked
              ? <Btn testID="qr-open-settings" icon="cog" label="Open Settings" onPress={() => Linking.openSettings()} />
              : <Btn testID="qr-allow-camera" icon="camera" label={asked ? "Try again" : "Allow camera"} onPress={async () => { setAsked(true); await request(); }} />}
          </View>
        )}
        <Btn testID="qr-close" variant="outline" label="Close" onPress={onClose} />
      </View>
    </Modal>
  );
}
