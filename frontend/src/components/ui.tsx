import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  PressableProps,
  StyleProp,
  Text,
  TextInput,
  TextInputProps,
  TextProps,
  View,
  ViewStyle,
} from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { fonts, makeStyles, radius, space, useTheme } from "@/src/theme";

export const Icon = Lucide;
export type IconName = React.ComponentProps<typeof Lucide>["name"];

type Variant = "display" | "title" | "heading" | "body" | "bodyStrong" | "caption" | "label";

export function T({ variant = "body", style, ...rest }: TextProps & { variant?: Variant }) {
  const styles = useTextStyles();
  // Wrap only at word boundaries (no hyphenation / mid-word breaks on Android).
  return (
    <Text
      textBreakStrategy="simple"
      android_hyphenationFrequency="none"
      {...rest}
      style={[styles[variant], style]}
      maxFontSizeMultiplier={1.8}
    />
  );
}

const useTextStyles = makeStyles((c) => ({
  display: { fontFamily: fonts.extrabold, fontSize: 32, lineHeight: 38, color: c.onSurface, letterSpacing: -0.5 },
  title: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 30, color: c.onSurface, letterSpacing: -0.3 },
  heading: { fontFamily: fonts.bold, fontSize: 18, lineHeight: 24, color: c.onSurface },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.onSurface },
  bodyStrong: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: c.onSurface },
  caption: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: c.muted },
  label: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: c.onSurface },
}));

type ButtonProps = Omit<PressableProps, "style"> & {
  title: string;
  loading?: boolean;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
};

export function Button({ title, loading, variant = "primary", icon, style, disabled, ...rest }: ButtonProps) {
  const styles = useButtonStyles();
  const { colors } = useTheme();
  const fg =
    variant === "primary"
      ? colors.onBrandPrimary
      : variant === "danger"
        ? colors.error
        : variant === "secondary"
          ? colors.onBrandTertiary
          : colors.brandPrimary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!disabled || !!loading, busy: !!loading }}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.base,
        styles[variant],
        (disabled || loading) && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={20} color={fg} /> : null}
          <T variant="bodyStrong" style={{ color: fg, flexShrink: 1, textAlign: "center" }}>
            {title}
          </T>
        </>
      )}
    </Pressable>
  );
}

const useButtonStyles = makeStyles((c) => ({
  base: {
    minHeight: 54,
    borderRadius: radius.md,
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
  },
  primary: { backgroundColor: c.brandPrimary },
  secondary: { backgroundColor: c.brandTertiary },
  danger: { backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.error },
  ghost: { backgroundColor: "transparent" },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
}));

type FieldProps = TextInputProps & { label: string; error?: string | null; icon?: IconName; secureToggle?: boolean };

export function TextField({ label, error, icon, secureToggle, style, testID, ...rest }: FieldProps) {
  const styles = useFieldStyles();
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(!!secureToggle);
  return (
    <View style={styles.wrap}>
      <T variant="label">{label}</T>
      <View style={[styles.box, focused && styles.focused, !!error && styles.errorBox]}>
        {icon ? <Icon name={icon} size={20} color={colors.muted} /> : null}
        <TextInput
          testID={testID}
          accessibilityLabel={label}
          placeholderTextColor={colors.muted}
          style={[styles.input, style]}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          secureTextEntry={hidden}
          maxFontSizeMultiplier={1.8}
          {...rest}
        />
        {secureToggle ? (
          <Pressable
            testID={testID ? `${testID}-toggle-visibility` : undefined}
            accessibilityRole="button"
            accessibilityLabel={hidden ? "Wachtwoord tonen" : "Wachtwoord verbergen"}
            onPress={() => setHidden((h) => !h)}
            hitSlop={12}
            style={styles.eye}
          >
            <Icon name={hidden ? "eye" : "eye-off"} size={20} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <T variant="caption" style={styles.errorText} testID={testID ? `${testID}-error` : undefined}>
          {error}
        </T>
      ) : null}
    </View>
  );
}

const useFieldStyles = makeStyles((c) => ({
  wrap: { gap: space.sm },
  box: {
    minHeight: 54,
    borderRadius: radius.md,
    backgroundColor: c.surfaceTertiary,
    borderWidth: 1.5,
    borderColor: "transparent",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: space.lg,
    gap: space.md,
  },
  focused: { borderColor: c.brandPrimary, backgroundColor: c.surfaceSecondary },
  errorBox: { borderColor: c.error },
  input: { flex: 1, fontFamily: fonts.medium, fontSize: 16, color: c.onSurface, paddingVertical: space.md },
  eye: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", marginRight: -space.md },
  errorText: { color: c.error },
}));

export function ProgressBar({
  percent,
  color,
  height = 8,
  testID,
}: {
  percent: number;
  color?: string;
  height?: number;
  testID?: string;
}) {
  const { colors } = useTheme();
  const w = useSharedValue(0);
  useEffect(() => {
    w.value = withTiming(Math.max(0, Math.min(100, percent)), { duration: 500 });
  }, [percent, w]);
  const fill = useAnimatedStyle(() => ({ width: `${w.value}%` }));
  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityLabel={`Voortgang ${percent} procent`}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={{ height, borderRadius: height, backgroundColor: colors.surfaceTertiary, overflow: "hidden" }}
    >
      <Animated.View style={[{ height, borderRadius: height, backgroundColor: color ?? colors.brandPrimary }, fill]} />
    </View>
  );
}

type DeptLike = { name: string; icon: string; color: number };

export function useDeptColors(colorIndex: number) {
  const { colors } = useTheme();
  const palette = [
    { fg: colors.keuken, tint: colors.keukenTint },
    { fg: colors.bediening, tint: colors.bedieningTint },
    { fg: colors.dept2, tint: colors.dept2Tint },
    { fg: colors.dept3, tint: colors.dept3Tint },
    { fg: colors.dept4, tint: colors.dept4Tint },
    { fg: colors.dept5, tint: colors.dept5Tint },
  ];
  return palette[((colorIndex % palette.length) + palette.length) % palette.length];
}

export function DeptBadge({ department, testID }: { department: DeptLike; testID?: string }) {
  const c = useDeptColors(department.color);
  return (
    <View
      testID={testID}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space.xs,
        alignSelf: "flex-start",
        paddingHorizontal: space.sm,
        paddingVertical: 2,
        borderRadius: radius.pill,
        backgroundColor: c.tint,
      }}
    >
      <Icon name={department.icon as IconName} size={13} color={c.fg} />
      <T variant="caption" style={{ color: c.fg, fontFamily: fonts.semibold }} numberOfLines={1}>
        {department.name}
      </T>
    </View>
  );
}

export function DeptIcon({ department, size = 48 }: { department: DeptLike; size?: number }) {
  const c = useDeptColors(department.color);
  return (
    <View style={{ width: size, height: size, borderRadius: radius.md, backgroundColor: c.tint, alignItems: "center", justifyContent: "center" }}>
      <Icon name={department.icon as IconName} size={Math.round(size / 2)} color={c.fg} />
    </View>
  );
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function ErrorState({ message, onRetry, testID }: { message: string; onRetry: () => void; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={{ alignItems: "center", padding: space.xl, gap: space.md }}>
      <Icon name="triangle-alert" size={36} color={colors.error} />
      <T variant="heading">Fout bij laden</T>
      <T variant="body" style={{ color: colors.muted, textAlign: "center" }}>
        {message}
      </T>
      <Button title="Opnieuw proberen" icon="refresh-cw" variant="secondary" onPress={onRetry} testID="retry-button" />
    </View>
  );
}
