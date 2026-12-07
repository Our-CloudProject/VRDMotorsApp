import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { storage } from "@/src/utils/storage";
import { api } from "@/src/api";

async function installId() {
  let id = await storage.getItem<string | null>("vrd_install_id", null);
  if (!id) {
    id = `inst-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    await storage.setItem("vrd_install_id", id);
  }
  return id;
}

/** Permission first, then native FCM/APNs token, then authenticated backend registration. Never blocks the app. */
export async function registerForPush() {
  if (Platform.OS === "web") return;
  try {
    const cur = await Notifications.getPermissionsAsync();
    const st = cur.granted ? cur : cur.canAskAgain ? await Notifications.requestPermissionsAsync() : cur;
    if (!st.granted) return;
    const tok = await Notifications.getDevicePushTokenAsync();
    await api("/register-push", { method: "POST", body: { platform: Platform.OS, device_token: String(tok.data), install_id: await installId() } });
  } catch {}
}

export async function unregisterPush() {
  if (Platform.OS === "web") return;
  try { await api("/unregister-push", { method: "POST", body: { install_id: await installId() } }); } catch {}
}
