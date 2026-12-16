import { OWNER_ONLY_TASKS, useRights } from "@/src/rights";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Department } from "@/src/api";
import { DepartmentSheet } from "@/src/components/edit-sheets";
import { ScreenBackground } from "@/src/components/screen-background";
import { useToast } from "@/src/components/toast";
import { Button, DeptIcon, ErrorState, Icon, T } from "@/src/components/ui";
import { useDepartments } from "@/src/departments";
import { NATIVE_TAB_BAR_HEIGHT, USE_NATIVE_TABS } from "@/src/platform";
import { makeStyles, radius, space, useTheme } from "@/src/theme";

export default function ChecklistTab() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { canEditTasks } = useRights();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useDepartments();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: (v: { name: string; icon: string }) => api<Department>("/departments", { method: "POST", body: v }),
    onSuccess: (d) => {
      qc.invalidateQueries();
      setAdding(false);
      toast(`Afdeling ${d.name} is aangemaakt`);
      router.push(`/afdeling/${d.id}`);
    },
    onError: (e: Error) => setError(e.message),
  });

  const addStandard = useMutation({
    mutationFn: (d: Department) => api<{ added: number }>(`/departments/${d.id}/items/standard`, { method: "POST" }),
    onSuccess: ({ added }, d) => {
      qc.invalidateQueries();
      toast(added === 0 ? "Alle standaardtaken staan er al" : `${added} standaardtaken toegevoegd aan ${d.name}`);
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const tabOffset = USE_NATIVE_TABS ? insets.bottom + NATIVE_TAB_BAR_HEIGHT : 0;

  return (
    <ScreenBackground testID="checklist-tab-screen">
      <View style={[styles.header, { paddingTop: insets.top + space.md }]}>
        <T variant="title" accessibilityRole="header">
          Checklijst
        </T>
        <T variant="body" style={{ color: colors.muted }}>
          Beheer per afdeling de taken die je met je team aftekent.
        </T>
      </View>
      {q.isLoading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: space.xxl }} testID="departments-loading" />
      ) : q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => { q.refetch(); }} testID="departments-error" />
      ) : (
        <FlatList
          testID="departments-list"
          data={q.departments}
          keyExtractor={(d) => d.id}
          contentContainerStyle={[styles.list, { paddingBottom: tabOffset + space.xl }]}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brandPrimary} />}
          renderItem={({ item, index }) => (
            <Animated.View entering={FadeInDown.delay(index * 50).duration(300)} style={styles.card}>
              <Pressable
                testID={`department-card-${item.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${item.name}: ${item.item_count} taken, ${item.staff_count} medewerkers. Tik om te beheren`}
                onPress={() => router.push(`/afdeling/${item.id}`)}
                style={({ pressed }) => [styles.cardMain, pressed && { opacity: 0.85 }]}
              >
                <DeptIcon department={item} />
                <View style={{ flex: 1, gap: 2 }}>
                  <T variant="heading" numberOfLines={2}>
                    {item.name}
                  </T>
                  <T variant="caption" testID={`department-card-counts-${item.id}`}>
                    {item.item_count} {item.item_count === 1 ? "taak" : "taken"} · {item.staff_count}{" "}
                    {item.staff_count === 1 ? "medewerker" : "medewerkers"}
                  </T>
                  {item.item_count === 0 ? (
                    <T variant="caption" style={{ color: colors.warning }}>
                      Nog geen taken – voeg je eerste taak toe
                    </T>
                  ) : null}
                </View>
                <Icon name="chevron-right" size={22} color={colors.muted} />
              </Pressable>
              {canEditTasks && item.item_count === 0 && item.has_standard ? (
                <Button
                  title="Standaardtaken toevoegen"
                  icon="list-plus"
                  loading={addStandard.isPending && addStandard.variables?.id === item.id}
                  onPress={() => addStandard.mutate(item)}
                  style={styles.standardBtn}
                  testID={`department-add-standard-${item.id}`}
                />
              ) : null}
            </Animated.View>
          )}
          ListEmptyComponent={
            <View style={styles.empty} testID="departments-empty">
              <Icon name="layers" size={32} color={colors.brandPrimary} />
              <T variant="bodyStrong">Nog geen afdelingen</T>
              <T style={{ color: colors.muted, textAlign: "center" }}>Maak een afdeling aan, bijvoorbeeld Keuken, Bediening of Bar.</T>
            </View>
          }
          ListFooterComponent={
            !canEditTasks ? (
              <T variant="caption" style={{ marginTop: space.sm }} testID="checklist-owner-only-note">
                {OWNER_ONLY_TASKS}
              </T>
            ) : <Button
              title="Afdeling toevoegen"
              icon="folder-plus"
              variant="secondary"
              onPress={() => {
                setError(null);
                setAdding(true);
              }}
              style={{ marginTop: space.sm }}
              testID="add-department-button"
            />
          }
        />
      )}
      <DepartmentSheet
        visible={adding}
        onClose={() => setAdding(false)}
        title="Nieuwe afdeling"
        loading={create.isPending}
        error={error}
        onSubmit={(name, icon) => {
          setError(null);
          create.mutate({ name, icon });
        }}
      />
    </ScreenBackground>
  );
}

const useStyles = makeStyles((c) => ({
  header: { paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.xs, borderBottomWidth: 1, borderBottomColor: c.divider },
  list: { padding: space.xl, gap: space.md },
  card: {
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
    shadowColor: "#000",
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  empty: { alignItems: "center", gap: space.md, paddingVertical: space.xxl },
  cardMain: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 44 },
  standardBtn: { minHeight: 44, paddingVertical: space.sm },
}));
