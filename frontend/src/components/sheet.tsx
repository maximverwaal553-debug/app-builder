import React from "react";
import { Modal, Platform, Pressable, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Icon, IconName, T } from "@/src/components/ui";
import { makeStyles, radius, space, useTheme } from "@/src/theme";

export function Sheet({
  visible,
  onClose,
  title,
  children,
  testID,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  testID?: string;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.flex}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Sluiten" testID={testID ? `${testID}-backdrop` : undefined} />
        <View testID={testID} style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <T variant="heading" style={styles.flex} accessibilityRole="header">
              {title}
            </T>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Sluiten"
              testID={testID ? `${testID}-close` : undefined}
              style={styles.close}
            >
              <Icon name="x" size={22} color={colors.onSurfaceTertiary} />
            </Pressable>
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function ConfirmSheet({
  visible,
  title,
  message,
  confirmLabel,
  confirmIcon = "trash-2",
  loading,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  confirmIcon?: IconName;
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title={title} testID="confirm-sheet">
      <T style={{ color: colors.onSurfaceTertiary, marginBottom: space.xl }}>{message}</T>
      <View style={{ gap: space.sm }}>
        <Button
          title={confirmLabel}
          icon={confirmIcon}
          loading={loading}
          onPress={onConfirm}
          style={{ backgroundColor: colors.error }}
          testID="confirm-sheet-confirm-button"
        />
        <Button title="Annuleren" variant="ghost" onPress={onClose} testID="confirm-sheet-cancel-button" />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: c.scrim },
  sheet: {
    backgroundColor: c.surfaceSecondary,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: space.xl,
    paddingTop: space.sm,
  },
  handle: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: c.borderStrong, marginBottom: space.md },
  header: { flexDirection: "row", alignItems: "center", marginBottom: space.lg, gap: space.sm },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: c.surfaceTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
}));
