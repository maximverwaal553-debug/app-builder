import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, T } from "@/src/components/ui";
import { fonts, makeStyles, radius, space, useTheme } from "@/src/theme";

type ToastType = "success" | "error";
export type ToastAction = { label: string; onPress: () => void };
type ToastState = { id: number; message: string; type: ToastType; action?: ToastAction } | null;

const ToastContext = createContext<(message: string, type?: ToastType, action?: ToastAction) => void>(() => {});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();

  const show = useCallback((message: string, type: ToastType = "success", action?: ToastAction) => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ id: Date.now(), message, type, action });
    timer.current = setTimeout(() => setToast(null), action ? 6000 : 2800);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast ? (
        <View pointerEvents={toast.action ? "box-none" : "none"} style={[styles.host, { bottom: insets.bottom + 72 }]}>
          <Animated.View
            key={toast.id}
            entering={FadeInDown}
            exiting={FadeOutDown}
            testID="toast-message"
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
            style={[styles.toast, { backgroundColor: toast.type === "error" ? colors.error : colors.brandPrimary }]}
          >
            <Icon
              name={toast.type === "error" ? "triangle-alert" : "circle-check"}
              size={20}
              color={toast.type === "error" ? colors.onError : colors.onSurfaceInverse}
            />
            <T style={styles.text}>{toast.message}</T>
            {toast.action ? (
              <Pressable
                testID="toast-action-button"
                accessibilityRole="button"
                accessibilityLabel={toast.action.label}
                hitSlop={8}
                onPress={() => {
                  const a = toast.action!;
                  if (timer.current) clearTimeout(timer.current);
                  setToast(null);
                  a.onPress();
                }}
                style={({ pressed }) => [styles.action, pressed && { opacity: 0.7 }]}
              >
                <T style={styles.actionText}>{toast.action.label}</T>
              </Pressable>
            ) : null}
          </Animated.View>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

const useStyles = makeStyles((c) => ({
  host: { position: "absolute", left: space.lg, right: space.lg, alignItems: "center" },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.md,
    maxWidth: 520,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  text: { color: c.onSurfaceInverse, fontFamily: fonts.semibold, flexShrink: 1 },
  action: { minHeight: 44, justifyContent: "center", paddingHorizontal: space.md, borderRadius: radius.sm, backgroundColor: "rgba(255,255,255,0.18)" },
  actionText: { color: c.onSurfaceInverse, fontFamily: fonts.bold, textDecorationLine: "underline" },
}));
