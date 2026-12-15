import { Platform } from "react-native";

export const USE_NATIVE_TABS = Platform.OS === "ios" && parseInt(String(Platform.Version), 10) >= 26;

// Height of the iOS native tab bar (excluding the bottom inset); content underlaps it.
export const NATIVE_TAB_BAR_HEIGHT = 49;
