import { Image } from "expo-image";
import React from "react";
import { StyleProp, StyleSheet, View, ViewStyle } from "react-native";

import { fileUrl } from "@/src/api";
import { useSettings } from "@/src/departments";
import { useTheme } from "@/src/theme";

// Screen root that shows the company's own background photo (if set) behind a light veil,
// so cards and text keep their normal contrast.
export function ScreenBackground({ children, style, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { colors } = useTheme();
  const { data } = useSettings();
  const url = data?.background_url;
  return (
    <View testID={testID} style={[{ flex: 1, backgroundColor: colors.surface }, style]}>
      {url ? (
        <>
          <Image
            testID="app-background-image"
            source={{ uri: fileUrl(url) }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={200}
            accessible={false}
          />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.backgroundVeil }]} />
        </>
      ) : null}
      {children}
    </View>
  );
}
