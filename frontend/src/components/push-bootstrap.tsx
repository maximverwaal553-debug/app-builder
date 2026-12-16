import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";

import { useAuth } from "@/src/auth";
import { useSettings } from "@/src/departments";
import { registerDeviceForPush } from "@/src/push";

// Module scope so they exist before any push arrives.
if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}
if (Platform.OS === "android") {
  Notifications.setNotificationChannelAsync("default", {
    name: "Herinneringen",
    importance: Notifications.AndroidImportance.MAX,
    sound: "default",
  }).catch(() => {});
}

// Tap handling (opens Personeel) + re-register the device token on every app open when reminders are on.
export function PushBootstrap() {
  const router = useRouter();
  const { user } = useAuth();
  const settings = useSettings();
  const enabled = !!settings.data?.reminders.enabled;

  useEffect(() => {
    if (Platform.OS === "web") return;
    const open = (data: Record<string, any>) => {
      const url = data?.deeplink || data?.action_url;
      if (url && typeof url === "string" && url.startsWith("/")) router.push(url as any);
    };
    const sub = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification.request.content.data || {}));
    Notifications.getLastNotificationResponseAsync()
      .then((r) => {
        if (r) open(r.notification.request.content.data || {});
      })
      .catch(() => {});
    return () => sub.remove();
  }, [router]);

  useEffect(() => {
    if (user && enabled) registerDeviceForPush();
  }, [user, enabled]);

  return null;
}
