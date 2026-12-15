import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError, BACKEND_URL, fileUrl, getAuthToken, Settings } from "@/src/api";
import { useAuth } from "@/src/auth";
import { ChangePasswordSheet, DeleteAccountSheet } from "@/src/components/account-sheets";
import { ScreenBackground } from "@/src/components/screen-background";
import { ConfirmSheet, Sheet } from "@/src/components/sheet";
import { useToast } from "@/src/components/toast";
import { Button, Icon, T } from "@/src/components/ui";
import { useSettings } from "@/src/departments";
import { NATIVE_TAB_BAR_HEIGHT, USE_NATIVE_TABS } from "@/src/platform";
import { uploadForm } from "@/src/utils/upload";
import { makeStyles, radius, space, useTheme } from "@/src/theme";

type PermissionSheet = "explain" | "blocked" | null;

export default function SettingsScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { user, logout } = useAuth();
  const settings = useSettings();
  const [permSheet, setPermSheet] = useState<PermissionSheet>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [changePw, setChangePw] = useState(false);
  const [deleteAccount, setDeleteAccount] = useState(false);

  const upload = useMutation({
    mutationFn: async (asset: ImagePicker.ImagePickerAsset) => {
      // Compress on device: max 1440px wide JPEG keeps uploads fast and small.
      const ctx = ImageManipulator.manipulate(asset.uri);
      if ((asset.width ?? 0) > 1440) ctx.resize({ width: 1440 });
      const rendered = await ctx.renderAsync();
      const saved = await rendered.saveAsync({ compress: 0.72, format: SaveFormat.JPEG });
      const res = await uploadForm(`${BACKEND_URL}/api/settings/background`, {
        headers: { Authorization: `Bearer ${getAuthToken() ?? ""}` },
        files: { file: { uri: saved.uri, name: "achtergrond.jpg", mimeType: "image/jpeg" } },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new ApiError(typeof data?.detail === "string" ? data.detail : "Uploaden mislukt. Probeer het opnieuw.", res.status);
      return data as Settings;
    },
    onSuccess: (s) => {
      qc.setQueryData(["settings"], s);
      toast("Achtergrondfoto ingesteld");
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const remove = useMutation({
    mutationFn: () => api<Settings>("/settings/background", { method: "DELETE" }),
    onSuccess: (s) => {
      qc.setQueryData(["settings"], s);
      setConfirmRemove(false);
      toast("Standaard achtergrond hersteld");
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const launchPicker = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9, allowsEditing: false });
    if (!result.canceled && result.assets[0]) upload.mutate(result.assets[0]);
  };

  const onChoosePhoto = async () => {
    if (Platform.OS === "web") return launchPicker();
    const perm = await ImagePicker.getMediaLibraryPermissionsAsync();
    if (perm.granted) return launchPicker();
    setPermSheet(perm.canAskAgain ? "explain" : "blocked");
  };

  const requestPermission = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.granted) {
      setPermSheet(null);
      launchPicker();
    } else {
      setPermSheet(perm.canAskAgain ? null : "blocked");
      if (perm.canAskAgain) toast("Zonder toegang tot je foto's kun je geen achtergrond kiezen", "error");
    }
  };

  const bg = settings.data?.background_url;
  const tabOffset = USE_NATIVE_TABS ? insets.bottom + NATIVE_TAB_BAR_HEIGHT : 0;

  return (
    <ScreenBackground testID="settings-screen">
      <View style={[styles.header, { paddingTop: insets.top + space.md }]}>
        <T variant="title" accessibilityRole="header">
          Instellingen
        </T>
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: tabOffset + space.xl }]}>
        <View style={styles.card}>
          <T variant="label" style={styles.cardTitle}>
            Bedrijf
          </T>
          <View style={styles.infoRow}>
            <Icon name="building-2" size={20} color={colors.muted} />
            <T variant="bodyStrong" style={{ flex: 1 }} testID="settings-company-name">
              {settings.data?.company_name ?? user?.company_name}
            </T>
          </View>
          <View style={styles.infoRow}>
            <Icon name="mail" size={20} color={colors.muted} />
            <T style={{ flex: 1 }} testID="settings-email">
              {user?.email}
            </T>
          </View>
        </View>

        <View style={styles.card}>
          <T variant="label" style={styles.cardTitle}>
            Achtergrondfoto
          </T>
          <T style={{ color: colors.muted }}>
            Kies een eigen foto van je zaak. We leggen er een lichte laag over zodat alles goed leesbaar blijft.
          </T>
          <View style={styles.preview} testID="settings-background-preview">
            <Image
              source={bg ? { uri: fileUrl(bg) } : require("../../assets/images/dashboard-hero.jpg")}
              style={styles.abs}
              contentFit="cover"
              cachePolicy="memory-disk"
              accessibilityLabel={bg ? "Huidige achtergrondfoto" : "Standaard achtergrond"}
            />
            <View style={styles.previewBadge}>
              <T variant="caption" style={{ color: colors.onSurfaceInverse }} testID="settings-background-status">
                {bg ? "Eigen foto" : "Standaard"}
              </T>
            </View>
          </View>
          <Button
            title={bg ? "Andere foto kiezen" : "Foto kiezen"}
            icon="image"
            onPress={onChoosePhoto}
            loading={upload.isPending}
            testID="settings-choose-photo-button"
          />
          {bg ? (
            <Button
              title="Standaard achtergrond"
              icon="image-off"
              variant="secondary"
              onPress={() => setConfirmRemove(true)}
              testID="settings-remove-photo-button"
            />
          ) : null}
        </View>

        <View style={styles.card}>
          <T variant="label" style={styles.cardTitle}>
            Account
          </T>
          <Button
            title="Wachtwoord wijzigen"
            icon="key-round"
            variant="secondary"
            onPress={() => setChangePw(true)}
            testID="settings-change-password-button"
          />
          <Button title="Uitloggen" icon="log-out" variant="secondary" onPress={() => setConfirmLogout(true)} testID="settings-logout-button" />
          <Button
            title="Account verwijderen"
            icon="user-x"
            variant="danger"
            onPress={() => setDeleteAccount(true)}
            testID="settings-delete-account-button"
          />
        </View>
      </ScrollView>

      <ChangePasswordSheet visible={changePw} onClose={() => setChangePw(false)} />
      <DeleteAccountSheet visible={deleteAccount} onClose={() => setDeleteAccount(false)} />

      <Sheet visible={permSheet === "explain"} onClose={() => setPermSheet(null)} title="Toegang tot je foto's" testID="photo-permission-sheet">
        <View style={{ gap: space.lg }}>
          <T>Om een foto van je zaak als achtergrond te gebruiken, vragen we toegang tot je fotobibliotheek. We gebruiken alleen de foto die je kiest.</T>
          <Button title="Doorgaan" onPress={requestPermission} testID="photo-permission-continue" />
          <Button title="Niet nu" variant="ghost" onPress={() => setPermSheet(null)} testID="photo-permission-cancel" />
        </View>
      </Sheet>
      <Sheet visible={permSheet === "blocked"} onClose={() => setPermSheet(null)} title="Geen toegang tot foto's" testID="photo-permission-blocked-sheet">
        <View style={{ gap: space.lg }}>
          <T>{"Je hebt de toegang tot je foto's uitgezet."}{" Zet deze aan in de instellingen van je telefoon om een achtergrondfoto te kiezen."}</T>
          <Button
            title="Open Instellingen"
            icon="settings"
            onPress={() => {
              setPermSheet(null);
              Linking.openSettings();
            }}
            testID="photo-permission-open-settings"
          />
          <Button title="Sluiten" variant="ghost" onPress={() => setPermSheet(null)} testID="photo-permission-blocked-close" />
        </View>
      </Sheet>
      <ConfirmSheet
        visible={confirmRemove}
        title="Standaard achtergrond gebruiken?"
        message="Je eigen foto wordt verwijderd als achtergrond. Je kunt later altijd een nieuwe kiezen."
        confirmLabel="Foto verwijderen"
        confirmIcon="image-off"
        loading={remove.isPending}
        onClose={() => setConfirmRemove(false)}
        onConfirm={() => remove.mutate()}
      />
      <ConfirmSheet
        visible={confirmLogout}
        title="Uitloggen?"
        message="Je kunt altijd weer inloggen met je e-mailadres en wachtwoord."
        confirmLabel="Uitloggen"
        confirmIcon="log-out"
        onClose={() => setConfirmLogout(false)}
        onConfirm={async () => {
          setConfirmLogout(false);
          await logout();
          router.replace("/login");
        }}
      />
    </ScreenBackground>
  );
}

const useStyles = makeStyles((c) => ({
  header: { paddingHorizontal: space.xl, paddingBottom: space.lg, borderBottomWidth: 1, borderBottomColor: c.divider },
  content: { padding: space.xl, gap: space.lg },
  card: {
    backgroundColor: c.surfaceSecondary,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
    borderWidth: 1,
    borderColor: c.border,
  },
  cardTitle: { color: c.muted, textTransform: "uppercase", letterSpacing: 0.8 },
  infoRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 32 },
  preview: { height: 160, borderRadius: radius.md, overflow: "hidden", backgroundColor: c.surfaceTertiary },
  abs: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  previewBadge: {
    position: "absolute",
    left: space.sm,
    bottom: space.sm,
    backgroundColor: c.scrim,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
}));
