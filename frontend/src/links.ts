import * as WebBrowser from "expo-web-browser";
import { Linking } from "react-native";

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;
export const PRIVACY_URL = `${BASE}/api/privacy`;
export const SUPPORT_EMAIL = "maximverwaal553@gmail.com";

export const openPrivacy = () => WebBrowser.openBrowserAsync(PRIVACY_URL).catch(() => Linking.openURL(PRIVACY_URL));
export const openSupportMail = () =>
  Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Horeca Checklijst – hulp")}`).catch(() =>
    WebBrowser.openBrowserAsync(`${BASE}/api/support`),
  );
