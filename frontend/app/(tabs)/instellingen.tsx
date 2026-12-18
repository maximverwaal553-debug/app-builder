import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError, BACKEND_URL, fileUrl, getAuthToken, Settings } from "@/src/api";
import { useAuth } from "@/src/auth";
import { ChangePasswordSheet, DeleteAccountSheet } from "@/src/components/account-sheets";
import { TextSheet } from "@/src/components/edit-sheets";
import { PlanCard } from "@/src/components/plan-card";
import { openPrivacy, openSupportMail } from "@/src/links";
import { StaffPermissionCard } from "@/src/components/staff-permission-card";
import { RecentlyDeletedCard } from "@/src/components/recently-deleted-card";
import { TeamCard } from "@/src/components/team-card";
import { ReminderCard } from "@/src/components/reminder-card";
import { ScreenBackground } from "@/src/components/screen-background";
import { ConfirmSheet, Sheet } from "@/src/components/sheet";
import { useToast } from "@/src/components/toast";
import { Button, Icon, T } from "@/src/components/ui";
import { useSettings } from "@/src/departments";
import { NATIVE_TAB_BAR_HEIGHT, USE_NATIVE_TABS } from "@/src/platform";
import { uploadForm } from "@/src/utils/upload";
import { makeStyles, radius, space, useTheme } from "@/src/theme";

type PermissionSheet = "explain" | "blocked" | null;
type ImageKind = "background" | "logo";

export default function SettingsScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { user, logout, setUser } = useAuth();
  const settings = useSettings();
  const [permSheet, setPermSheet] = useState<PermissionSheet>(null);
  const [confirmRemove, setConfirmRemove] = useState<ImageKind | null>(null);
  const [pickKind, setPickKind] = useState<ImageKind>("background");
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [changePw, setChangePw] = useState(false);
  const [deleteAccount, setDeleteAccount] = useState(false);
  const [editName, setEditName] = useState(false);
  const isOwner = user?.role === "owner";
  // Roles can change (hoofdgebruiker overgedragen): refresh the logged-in user whenever Instellingen opens.
  useFocusEffect(
    useCallback(() => {
      api<NonNullable<typeof user>>("/auth/me").then(setUser).catch(() => {});
    }, [setUser]),
  );

  const saveName = useMutation({
    mutationFn: (name: string) => api<NonNullable<typeof user>>("/auth/me", { method: "PATCH", body: { name } }),
    onSuccess: (u) => {
      setUser(u);
      qc.invalidateQueries({ queryKey: ["settings"] });
      qc.invalidateQueries({ queryKey: ["team"] });
      setEditName(false);
      toast("Naam opgeslagen");
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const upload = useMutation({
    mutationFn: async ({ asset, kind }: { asset: ImagePicker.ImagePickerAsset; kind: ImageKind }) => {
      // Compress on device. Background: max 1440px JPEG. Logo: max 600px PNG (keeps transparency).
      const max = kind === "logo" ? 600 : 1440;
      const ctx = ImageManipulator.manipulate(asset.uri);
      if ((asset.width ?? 0) > max) ctx.resize({ width: max });
      const rendered = await ctx.renderAsync();
      const saved = await rendered.saveAsync(kind === "logo" ? { format: SaveFormat.PNG } : { compress: 0.72, format: SaveFormat.JPEG });
      const res = await uploadForm(`${BACKEND_URL}/api/settings/${kind}`, {
        headers: { Authorization: `Bearer ${getAuthToken() ?? ""}` },
        files: {
          file:
            kind === "logo"
              ? { uri: saved.uri, name: "logo.png", mimeType: "image/png" }
              : { uri: saved.uri, name: "achtergrond.jpg", mimeType: "image/jpeg" },
        },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new ApiError(typeof data?.detail === "string" ? data.detail : "Uploaden mislukt. Probeer het opnieuw.", res.status);
      return data as Settings;
    },
    onSuccess: (s, { kind }) => {
      qc.setQueryData(["settings"], s);
      toast(kind === "logo" ? "Logo ingesteld" : "Achtergrondfoto ingesteld");
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const remove = useMutation({
    mutationFn: (kind: ImageKind) => api<Settings>(`/settings/${kind}`, { method: "DELETE" }),
    onSuccess: (s, kind) => {
      qc.setQueryData(["settings"], s);
      setConfirmRemove(null);
      toast(kind === "logo" ? "Logo verwijderd" : "Standaard achtergrond hersteld");
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const launchPicker = async (kind: ImageKind) => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9, allowsEditing: false });
    if (!result.canceled && result.assets[0]) upload.mutate({ asset: result.assets[0], kind });
  };

  const onChoosePhoto = async (kind: ImageKind) => {
    setPickKind(kind);
    if (Platform.OS === "web") return launchPicker(kind);
    const perm = await ImagePicker.getMediaLibraryPermissionsAsync();
    if (perm.granted) return launchPicker(kind);
    setPermSheet(perm.canAskAgain ? "explain" : "blocked");
  };

  const requestPermission = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.granted) {
      setPermSheet(null);
      launchPicker(pickKind);
    } else {
      setPermSheet(perm.canAskAgain ? null : "blocked");
      if (perm.canAskAgain) toast("Zonder toegang tot je foto's kun je geen achtergrond kiezen", "error");
    }
  };

  const bg = settings.data?.background_url;
  const logo = settings.data?.logo_url;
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
            <Icon name="building-2" size={20} color={colors.brandPrimary} />
            <T variant="bodyStrong" style={{ flex: 1 }} testID="settings-company-name">
              {settings.data?.company_name ?? user?.company_name}
            </T>
          </View>
          <View style={styles.infoRow}>
            <Icon name="mail" size={20} color={colors.brandPrimary} />
            <T style={styles.shrink} numberOfLines={1} ellipsizeMode="tail" testID="settings-email">
              {user?.email}
            </T>
          </View>
          <Pressable
            testID="settings-name-row"
            accessibilityRole="button"
            accessibilityLabel={`Je naam: ${user?.name || "nog niet ingevuld"}. Tik om te wijzigen`}
            onPress={() => setEditName(true)}
            style={({ pressed }) => [styles.infoRow, pressed && { opacity: 0.7 }]}
          >
            <Icon name="user" size={20} color={colors.brandPrimary} />
            <View style={styles.shrink}>
              <T style={!user?.name && { color: colors.muted }} numberOfLines={1} testID="settings-name">
                {user?.name || "Je naam toevoegen"}
              </T>
              <T variant="caption" style={styles.roleBadge} testID="settings-role">
                {isOwner ? "Eigenaar" : "Leidinggevende"}
              </T>
            </View>
            <Icon name="pencil" size={18} color={colors.brandPrimary} />
          </Pressable>
        </View>

        <PlanCard />
        {isOwner ? <StaffPermissionCard /> : null}
        <TeamCard />
        <RecentlyDeletedCard />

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
          {!isOwner ? (
            <T variant="caption" testID="settings-background-owner-only">
              Alleen de eigenaar kan de achtergrondfoto aanpassen.
            </T>
          ) : null}
          {isOwner ? (
          <Button
            title={bg ? "Andere foto kiezen" : "Foto kiezen"}
            icon="image"
            onPress={() => onChoosePhoto("background")}
            loading={upload.isPending && upload.variables?.kind === "background"}
            testID="settings-choose-photo-button"
          />
          ) : null}
          {isOwner && bg ? (
            <Button
              title="Standaard achtergrond"
              icon="image-off"
              variant="secondary"
              onPress={() => setConfirmRemove("background")}
              testID="settings-remove-photo-button"
            />
          ) : null}
        </View>

        <View style={styles.card} testID="logo-card">
          <T variant="label" style={styles.cardTitle}>
            Logo voor certificaten
          </T>
          <T style={{ color: colors.muted }}>Je logo komt vaag op de achtergrond van elk certificaat.</T>
          {logo ? (
            <View style={styles.logoBox} testID="settings-logo-preview">
              <Image source={{ uri: fileUrl(logo) }} style={styles.logo} contentFit="contain" cachePolicy="memory-disk" accessibilityLabel="Huidig logo" />
            </View>
          ) : (
            <View style={[styles.logoBox, styles.logoEmpty]} testID="settings-logo-empty">
              <Icon name="award" size={28} color={colors.brandPrimary} />
              <T variant="caption">Nog geen logo – certificaten gebruiken de standaard opmaak</T>
            </View>
          )}
          {!isOwner ? (
            <T variant="caption" testID="settings-logo-owner-only">
              Alleen de eigenaar kan het logo aanpassen.
            </T>
          ) : null}
          {isOwner ? (
          <Button
            title={logo ? "Ander logo kiezen" : "Logo kiezen"}
            icon="image"
            variant={logo ? "secondary" : "primary"}
            onPress={() => onChoosePhoto("logo")}
            loading={upload.isPending && upload.variables?.kind === "logo"}
            testID="settings-choose-logo-button"
          />
          ) : null}
          {isOwner && logo ? (
            <Button title="Logo verwijderen" icon="image-off" variant="ghost" onPress={() => setConfirmRemove("logo")} testID="settings-remove-logo-button" />
          ) : null}
        </View>

        {settings.data ? <ReminderCard settings={settings.data} /> : null}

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
          <Button title="Privacybeleid" icon="shield" variant="ghost" onPress={openPrivacy} testID="settings-privacy-button" />
          <Button title="Hulp & contact" icon="mail" variant="ghost" onPress={openSupportMail} testID="settings-support-button" />
          <Button title="Uitloggen" icon="log-out" variant="secondary" onPress={() => setConfirmLogout(true)} testID="settings-logout-button" />
          <Button
            title={isOwner ? "Account verwijderen" : "Mijn login verwijderen"}
            icon="user-x"
            variant="danger"
            onPress={() => setDeleteAccount(true)}
            testID="settings-delete-account-button"
          />
        </View>
      </ScrollView>

      <ChangePasswordSheet visible={changePw} onClose={() => setChangePw(false)} />
      <TextSheet
        visible={editName}
        onClose={() => setEditName(false)}
        title="Je naam"
        label="Naam"
        placeholder="Bijv. Sanne de Vries"
        initialValue={user?.name || (user?.email.split("@")[0] ?? "")}
        maxLength={80}
        allowEmpty
        loading={saveName.isPending}
        onSubmit={(v) => saveName.mutate(v)}
        testID="name-sheet"
      />
      <DeleteAccountSheet visible={deleteAccount} onClose={() => setDeleteAccount(false)} />

      <Sheet visible={permSheet === "explain"} onClose={() => setPermSheet(null)} title="Toegang tot je foto's" testID="photo-permission-sheet">
        <View style={{ gap: space.lg }}>
          <T>{"Om een afbeelding uit je fotobibliotheek te kiezen (achtergrond of logo), vragen we toegang. We gebruiken alleen de afbeelding die je kiest."}</T>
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
        visible={!!confirmRemove}
        title={confirmRemove === "logo" ? "Logo verwijderen?" : "Standaard achtergrond gebruiken?"}
        message={
          confirmRemove === "logo"
            ? "Certificaten krijgen weer de standaard opmaak zonder logo."
            : "Je eigen foto wordt verwijderd als achtergrond. Je kunt later altijd een nieuwe kiezen."
        }
        confirmLabel={confirmRemove === "logo" ? "Logo verwijderen" : "Foto verwijderen"}
        confirmIcon="image-off"
        loading={remove.isPending}
        onClose={() => setConfirmRemove(null)}
        onConfirm={() => confirmRemove && remove.mutate(confirmRemove)}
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
  shrink: { flex: 1, minWidth: 0 },
  roleBadge: { alignSelf: "flex-start", marginTop: 2, color: c.onBrandTertiary, backgroundColor: c.brandTertiary, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2, overflow: "hidden" },
  preview: { height: 160, borderRadius: radius.md, overflow: "hidden", backgroundColor: c.surfaceTertiary },
  logoBox: {
    height: 120,
    borderRadius: radius.md,
    backgroundColor: c.surfaceTertiary,
    alignItems: "center",
    justifyContent: "center",
    padding: space.md,
    borderWidth: 1,
    borderColor: c.border,
  },
  logoEmpty: { gap: space.sm, borderStyle: "dashed" },
  logo: { width: "100%", height: "100%" },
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
