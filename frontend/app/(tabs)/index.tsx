import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, DeptStats, fileUrl, Overview } from "@/src/api";
import { useAuth } from "@/src/auth";
import { ScreenBackground } from "@/src/components/screen-background";
import { ConfirmSheet, Sheet } from "@/src/components/sheet";
import { InviteCode } from "@/src/components/team-card";
import { Button, DeptIcon, ErrorState, Icon, ProgressBar, T, useDeptColors } from "@/src/components/ui";
import { useSettings } from "@/src/departments";
import { NATIVE_TAB_BAR_HEIGHT, USE_NATIVE_TABS } from "@/src/platform";
import { fonts, makeStyles, radius, space, useTheme } from "@/src/theme";

export default function OverviewScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const { welkom } = useLocalSearchParams<{ welkom?: string }>();
  const closeWelcome = () => router.setParams({ welkom: undefined });
  const q = useQuery({ queryKey: ["overview"], queryFn: () => api<Overview>("/overview"), enabled: !!user });
  const data = q.data;
  const bgUrl = useSettings().data?.background_url;

  const bottomPad = (USE_NATIVE_TABS ? insets.bottom + NATIVE_TAB_BAR_HEIGHT : 0) + space.xl;

  return (
    <ScreenBackground testID="overview-screen">
      <View style={styles.hero}>
        <Image
          source={bgUrl ? { uri: fileUrl(bgUrl) } : require("../../assets/images/dashboard-hero.jpg")}
          style={styles.abs}
          contentFit="cover"
          cachePolicy="memory-disk"
        />
        <LinearGradient colors={["rgba(0,0,0,0.25)", "rgba(0,0,0,0.78)"]} style={styles.abs} />
        <View style={[styles.heroInner, { paddingTop: insets.top + space.md }]}>
          <View style={styles.heroTop}>
            <View style={{ flex: 1 }}>
              <T style={styles.heroEyebrow}>Overzicht</T>
              <T style={styles.heroTitle} numberOfLines={2} testID="overview-company-name" accessibilityRole="header">
                {user?.company_name}
              </T>
            </View>
            <Pressable
              testID="logout-button"
              accessibilityRole="button"
              accessibilityLabel="Uitloggen"
              onPress={() => setConfirmLogout(true)}
              style={({ pressed }) => [styles.logout, pressed && { opacity: 0.7 }]}
            >
              <Icon name="log-out" size={20} color={colors.onBrandPrimary} />
            </Pressable>
          </View>
          <View style={styles.heroStats}>
            <View style={{ flex: 1 }}>
              <T style={styles.heroBig} testID="overview-overall-percent">
                {data ? `${data.overall_percent}%` : "–"}
              </T>
              <T style={styles.heroLabel}>Totale voortgang</T>
            </View>
            <View style={styles.heroDivider} />
            <View style={{ flex: 1 }}>
              <T style={styles.heroBig} testID="overview-total-staff">
                {data ? data.total_staff : "–"}
              </T>
              <T style={styles.heroLabel}>Medewerkers</T>
            </View>
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomPad }]}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brandPrimary} />}
      >
        {q.isLoading ? (
          <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: space.xxl }} testID="overview-loading" />
        ) : q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => { q.refetch(); }} testID="overview-error" />
        ) : data ? (
          <>
            <T variant="heading">Per afdeling</T>
            {data.departments.map((d, i) => (
              <DeptCard key={d.id} stats={d} index={i} onPress={() => router.push({ pathname: "/(tabs)/personeel", params: { afdeling: d.id } })} />
            ))}
            {data.departments.length === 0 || data.departments.every((d) => d.item_count === 0) ? (
              <Pressable
                testID="overview-setup-checklist"
                accessibilityRole="button"
                accessibilityLabel="Stel je checklijst samen"
                onPress={() => router.push("/(tabs)/checklijst")}
                style={({ pressed }) => [styles.cta, pressed && { opacity: 0.85 }]}
              >
                <View style={styles.ctaIcon}>
                  <Icon name="list-checks" size={22} color={colors.onBrandPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <T variant="bodyStrong">Stel je checklijst samen</T>
                  <T variant="caption">Voeg per afdeling de taken toe die je wilt aftekenen.</T>
                </View>
                <Icon name="chevron-right" size={22} color={colors.muted} />
              </Pressable>
            ) : null}
            {data.total_staff === 0 ? (
              <Pressable
                testID="overview-add-first-staff"
                accessibilityRole="button"
                accessibilityLabel="Voeg je eerste medewerker toe"
                onPress={() => router.push({ pathname: "/(tabs)/personeel", params: { nieuw: "1" } })}
                style={({ pressed }) => [styles.cta, pressed && { opacity: 0.85 }]}
              >
                <View style={styles.ctaIcon}>
                  <Icon name="user-plus" size={22} color={colors.onBrandPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <T variant="bodyStrong">Voeg je eerste medewerker toe</T>
                  <T variant="caption">Geef elke medewerker een afdeling en teken taken af.</T>
                </View>
                <Icon name="chevron-right" size={22} color={colors.muted} />
              </Pressable>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <Sheet visible={welkom === "1"} onClose={closeWelcome} title="Welkom! Nodig je team uit" testID="welcome-invite-sheet">
        <View style={{ gap: space.lg }}>
          <T style={{ color: colors.muted }}>
            Dit is de uitnodigingscode van {user?.company_name}. Collega-leidinggevenden kiezen bij registreren “Ik heb een code” en
            vullen deze code in. Je vindt de code later ook in Instellingen.
          </T>
          <InviteCode />
          <Button title="Aan de slag" icon="arrow-right" onPress={closeWelcome} testID="welcome-invite-close-button" />
        </View>
      </Sheet>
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

function DeptCard({ stats, index, onPress }: { stats: DeptStats; index: number; onPress: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const accent = useDeptColors(stats.color).fg;
  return (
    <Animated.View entering={FadeInDown.delay(index * 80).duration(350)}>
      <Pressable
        testID={`overview-dept-card-${stats.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${stats.name}: ${stats.staff_count} medewerkers, ${stats.percent} procent voortgang`}
        onPress={onPress}
        style={({ pressed }) => [styles.card, pressed && { transform: [{ scale: 0.99 }], opacity: 0.95 }]}
      >
        <View style={styles.cardHead}>
          <DeptIcon department={stats} />
          <View style={{ flex: 1 }}>
            <T variant="heading" numberOfLines={2}>
              {stats.name}
            </T>
            <T variant="caption" testID={`overview-dept-count-${stats.id}`}>
              {stats.staff_count} {stats.staff_count === 1 ? "medewerker" : "medewerkers"} · {stats.item_count}{" "}
              {stats.item_count === 1 ? "taak" : "taken"}
            </T>
          </View>
          <T style={[styles.pct, { color: accent }]} testID={`overview-dept-percent-${stats.id}`}>
            {stats.percent}%
          </T>
        </View>
        <ProgressBar percent={stats.percent} color={accent} height={10} />
        <View style={styles.cardFoot}>
          <Icon name="circle-check" size={16} color={colors.muted} />
          <T variant="caption" style={{ flex: 1 }}>
            {stats.completed_staff} volledig opgeleid
          </T>
          <Icon name="chevron-right" size={20} color={colors.muted} />
        </View>
      </Pressable>
    </Animated.View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  abs: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  hero: { backgroundColor: c.surfaceInverse, overflow: "hidden" },
  heroInner: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.xl },
  heroTop: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  heroEyebrow: { fontFamily: fonts.semibold, fontSize: 13, letterSpacing: 1, textTransform: "uppercase", color: c.onSurfaceInverse, opacity: 0.85 },
  heroTitle: { fontFamily: fonts.extrabold, fontSize: 26, lineHeight: 32, color: c.onSurfaceInverse, marginTop: 2 },
  logout: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: c.brandPrimary,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroStats: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.lg,
  },
  heroDivider: { width: 1, alignSelf: "stretch", backgroundColor: "rgba(255,255,255,0.3)" },
  heroBig: { fontFamily: fonts.extrabold, fontSize: 30, lineHeight: 36, color: c.onSurfaceInverse },
  heroLabel: { fontFamily: fonts.medium, fontSize: 13, color: c.onSurfaceInverse, opacity: 0.9 },
  content: { padding: space.xl, gap: space.lg },
  card: {
    backgroundColor: c.surfaceSecondary,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
    borderWidth: 1,
    borderColor: c.border,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  cardHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  deptIcon: { width: 48, height: 48, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  pct: { fontFamily: fonts.extrabold, fontSize: 24 },
  cardFoot: { flexDirection: "row", alignItems: "center", gap: space.sm },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: c.brandTertiary,
    minHeight: 72,
  },
  ctaIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
}));
