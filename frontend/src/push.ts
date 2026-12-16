import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import { api } from "@/src/api";

// Register this phone with the Emergent push relay (user id comes from the session on the backend).
// Never blocks the app: Expo Go, web and unpublished preview builds simply return false.
export async function registerDeviceForPush(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return false;
    const token = await Notifications.getDevicePushTokenAsync();
    const value = typeof token.data === "string" ? token.data : JSON.stringify(token.data);
    await api("/push/register", { method: "POST", body: { platform: Platform.OS, device_token: value } });
    return true;
  } catch {
    return false;
  }
}

export function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Amsterdam";
  } catch {
    return "Europe/Amsterdam";
  }
}
