import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { Pressable, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, T } from "@/src/components/ui";
import { fonts, makeStyles, radius, space, useTheme } from "@/src/theme";

// Shared shell for the login and register screens: photo header + form card.
export function AuthShell({
  title,
  subtitle,
  children,
  footerText,
  footerAction,
  onFooterPress,
  testID,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footerText: string;
  footerAction: string;
  onFooterPress: () => void;
  testID: string;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  return (
    <View style={styles.root} testID={testID}>
      <KeyboardAwareScrollView
        bottomOffset={space.xl}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + space.xl }}
      >
        <View style={styles.hero}>
          <Image source={require("../../assets/images/auth-hero.jpg")} style={StyleSheetAbsolute} contentFit="cover" />
          <LinearGradient colors={["rgba(0,0,0,0.15)", "rgba(0,0,0,0.75)"]} style={StyleSheetAbsolute} />
          <View style={[styles.heroContent, { paddingTop: insets.top + space.xl }]}>
            <View style={styles.logo}>
              <Icon name="square-check" size={26} color={colors.onBrandPrimary} />
            </View>
            <T style={styles.brand}>Horeca Checklijst</T>
            <T style={styles.tagline}>Opleiding van je team, overzichtelijk afgetekend.</T>
          </View>
        </View>
        <View style={styles.card}>
          <T variant="title" accessibilityRole="header">
            {title}
          </T>
          <T variant="body" style={styles.subtitle}>
            {subtitle}
          </T>
          <View style={styles.form}>{children}</View>
          <View style={styles.footer}>
            <T variant="body" style={{ color: colors.muted }}>
              {footerText}
            </T>
            <Pressable
              onPress={onFooterPress}
              accessibilityRole="link"
              accessibilityLabel={footerAction}
              testID={`${testID}-switch-link`}
              style={styles.link}
            >
              <T style={styles.linkText}>{footerAction}</T>
            </Pressable>
          </View>
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const StyleSheetAbsolute = { position: "absolute" as const, top: 0, left: 0, right: 0, bottom: 0 };

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  hero: { minHeight: 280, justifyContent: "flex-end", backgroundColor: c.surfaceInverse },
  heroContent: { paddingHorizontal: space.xl, paddingBottom: space.xxxl, gap: space.sm },
  logo: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: c.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: space.sm,
  },
  brand: { fontFamily: fonts.extrabold, fontSize: 30, lineHeight: 36, color: c.onSurfaceInverse, letterSpacing: -0.5 },
  tagline: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22, color: c.onSurfaceInverse, opacity: 0.9 },
  card: {
    flex: 1,
    marginTop: -space.xl,
    backgroundColor: c.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
  },
  subtitle: { color: c.muted, marginTop: space.xs },
  form: { gap: space.lg, marginTop: space.xl },
  footer: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", marginTop: space.xl },
  link: { minHeight: 44, justifyContent: "center", paddingHorizontal: space.sm },
  linkText: { fontFamily: fonts.bold, fontSize: 16, color: c.brandPrimary },
}));
