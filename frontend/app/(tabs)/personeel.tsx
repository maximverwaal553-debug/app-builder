import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, SectionList, TextInput, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Department, DEPARTMENT_LABEL, StaffMember } from "@/src/api";
import { useAuth } from "@/src/auth";
import { AddStaffSheet } from "@/src/components/add-staff-sheet";
import { ConfirmSheet } from "@/src/components/sheet";
import { useToast } from "@/src/components/toast";
import { Button, DeptBadge, ErrorState, Icon, initials, ProgressBar, T } from "@/src/components/ui";
import { NATIVE_TAB_BAR_HEIGHT, USE_NATIVE_TABS } from "@/src/platform";
import { fonts, makeStyles, radius, space, useTheme } from "@/src/theme";

type Filter = "alle" | Department;
const FILTERS: { key: Filter; label: string }[] = [
  { key: "alle", label: "Alle" },
  { key: "keuken", label: "Keuken" },
  { key: "bediening", label: "Bediening" },
];

export default function StaffListScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const params = useLocalSearchParams<{ afdeling?: string; nieuw?: string }>();
  const [filter, setFilter] = useState<Filter>("alle");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [toDelete, setToDelete] = useState<StaffMember | null>(null);

  useEffect(() => {
    if (params.afdeling === "keuken" || params.afdeling === "bediening") setFilter(params.afdeling);
    if (params.nieuw === "1") setAdding(true);
    if (params.afdeling || params.nieuw) router.setParams({ afdeling: undefined, nieuw: undefined });
  }, [params.afdeling, params.nieuw, router]);

  const { user } = useAuth();
  const q = useQuery({ queryKey: ["staff"], queryFn: () => api<StaffMember[]>("/staff"), enabled: !!user });

  const del = useMutation({
    mutationFn: (s: StaffMember) => api(`/staff/${s.id}`, { method: "DELETE" }),
    onSuccess: (_, s) => {
      qc.invalidateQueries({ queryKey: ["staff"] });
      qc.invalidateQueries({ queryKey: ["overview"] });
      toast(`${s.name} is verwijderd`);
      setToDelete(null);
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const sections = useMemo(() => {
    const term = search.trim().toLowerCase();
    const rows = (q.data ?? []).filter((s) => !term || s.name.toLowerCase().includes(term));
    return (["keuken", "bediening"] as Department[])
      .filter((d) => filter === "alle" || filter === d)
      .map((d) => ({ key: d, title: DEPARTMENT_LABEL[d], data: rows.filter((s) => s.department === d) }))
      .filter((s) => s.data.length > 0 || filter !== "alle");
  }, [q.data, filter, search]);

  const total = sections.reduce((n, s) => n + s.data.length, 0);
  const tabOffset = USE_NATIVE_TABS ? insets.bottom + NATIVE_TAB_BAR_HEIGHT : 0;

  return (
    <View style={styles.root} testID="staff-list-screen">
      <View style={[styles.header, { paddingTop: insets.top + space.md }]}>
        <View style={styles.titleRow}>
          <T variant="title" accessibilityRole="header">
            Personeel
          </T>
          <T variant="caption" testID="staff-count">
            {q.data ? `${q.data.length} totaal` : ""}
          </T>
        </View>
        <View style={styles.search}>
          <Icon name="search" size={20} color={colors.muted} />
          <TextInput
            testID="staff-search-input"
            accessibilityLabel="Zoek medewerker"
            placeholder="Zoek op naam"
            placeholderTextColor={colors.muted}
            value={search}
            onChangeText={setSearch}
            style={styles.searchInput}
            returnKeyType="search"
            maxFontSizeMultiplier={1.6}
          />
          {search ? (
            <Pressable testID="staff-search-clear" accessibilityLabel="Zoekopdracht wissen" onPress={() => setSearch("")} style={styles.clear}>
              <Icon name="x" size={18} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow} contentContainerStyle={styles.chipRowContent}>
          {FILTERS.map((f) => {
            const active = f.key === filter;
            return (
              <Pressable
                key={f.key}
                testID={`staff-filter-${f.key}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Filter ${f.label}`}
                onPress={() => setFilter(f.key)}
                hitSlop={{ top: 6, bottom: 6 }}
                style={[styles.chip, active && styles.chipActive]}
              >
                <T style={[styles.chipText, active && styles.chipTextActive]}>{f.label}</T>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {q.isLoading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: space.xxl }} testID="staff-loading" />
      ) : q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => { q.refetch(); }} testID="staff-error" />
      ) : (
        <SectionList
          testID="staff-list"
          sections={sections}
          keyExtractor={(s) => s.id}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.listContent, { paddingBottom: tabOffset + 96 }]}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brandPrimary} />}
          renderSectionHeader={({ section }) =>
            filter === "alle" ? (
              <T variant="label" style={styles.sectionTitle} testID={`staff-section-${section.key}`}>
                {section.title} · {section.data.length}
              </T>
            ) : undefined
          }
          renderItem={({ item }) => (
            <StaffCard staff={item} onPress={() => router.push(`/staff/${item.id}`)} onDelete={() => setToDelete(item)} />
          )}
          ListFooterComponent={
            total === 0 ? (
              <View style={styles.empty} testID="staff-empty-state">
                <View style={styles.emptyIcon}>
                  <Icon name="users" size={32} color={colors.brandPrimary} />
                </View>
                <T variant="heading">{search ? "Geen medewerkers gevonden" : "Nog geen medewerkers"}</T>
                <T style={{ color: colors.muted, textAlign: "center" }}>
                  {search ? "Probeer een andere naam." : "Voeg een medewerker toe en teken vaardigheden af op de checklijst."}
                </T>
                {!search ? (
                  <Button title="Medewerker toevoegen" icon="user-plus" onPress={() => setAdding(true)} testID="staff-empty-add-button" />
                ) : null}
              </View>
            ) : undefined
          }
        />
      )}

      <Pressable
        testID="add-staff-fab"
        accessibilityRole="button"
        accessibilityLabel="Medewerker toevoegen"
        onPress={() => setAdding(true)}
        style={({ pressed }) => [styles.fab, { bottom: tabOffset + space.lg }, pressed && { transform: [{ scale: 0.96 }] }]}
      >
        <Icon name="plus" size={22} color={colors.onBrandPrimary} />
        <T style={styles.fabText}>Toevoegen</T>
      </Pressable>

      <AddStaffSheet visible={adding} onClose={() => setAdding(false)} initialDepartment={filter === "alle" ? undefined : filter} />
      <ConfirmSheet
        visible={!!toDelete}
        title="Medewerker verwijderen?"
        message={`${toDelete?.name ?? ""} en alle afgetekende onderdelen worden definitief verwijderd.`}
        confirmLabel="Verwijderen"
        loading={del.isPending}
        onClose={() => setToDelete(null)}
        onConfirm={() => toDelete && del.mutate(toDelete)}
      />
    </View>
  );
}

function StaffCard({ staff, onPress, onDelete }: { staff: StaffMember; onPress: () => void; onDelete: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const isK = staff.department === "keuken";
  const accent = isK ? colors.keuken : colors.bediening;
  return (
    <Animated.View entering={FadeIn.duration(250)}>
      <Pressable
        testID={`staff-card-${staff.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${staff.name}, ${DEPARTMENT_LABEL[staff.department]}, ${staff.percent} procent, ${staff.completed} van ${staff.total} onderdelen afgetekend`}
        onPress={onPress}
        style={({ pressed }) => [styles.card, pressed && { opacity: 0.92, transform: [{ scale: 0.99 }] }]}
      >
        <View style={[styles.cardTop, { paddingRight: 44 }]}>
          <View style={[styles.avatar, { backgroundColor: isK ? colors.keukenTint : colors.bedieningTint }]}>
            <T style={[styles.avatarText, { color: isK ? colors.onKeukenTint : colors.onBedieningTint }]}>{initials(staff.name)}</T>
          </View>
          <View style={{ flex: 1, gap: space.xs }}>
            <T variant="bodyStrong" numberOfLines={2}>
              {staff.name}
            </T>
            <DeptBadge department={staff.department} />
          </View>
          <T style={[styles.pct, { color: accent }]} testID={`staff-card-percent-${staff.id}`}>
            {staff.percent}%
          </T>
        </View>
        <ProgressBar percent={staff.percent} color={accent} />
        <T variant="caption">
          {staff.completed} van {staff.total} onderdelen afgetekend
        </T>
      </Pressable>
      <Pressable
        testID={`staff-card-delete-${staff.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${staff.name} verwijderen`}
        onPress={onDelete}
        style={({ pressed }) => [styles.del, pressed && { backgroundColor: colors.surfaceTertiary }]}
      >
        <Icon name="trash-2" size={20} color={colors.muted} />
      </Pressable>
    </Animated.View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: {
    paddingHorizontal: space.xl,
    backgroundColor: c.surface,
    borderBottomWidth: 1,
    borderBottomColor: c.divider,
    gap: space.md,
  },
  titleRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: c.surfaceTertiary,
    paddingHorizontal: space.md,
  },
  searchInput: { flex: 1, fontFamily: fonts.medium, fontSize: 16, color: c.onSurface, paddingVertical: space.sm },
  clear: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -space.sm },
  chipRow: { height: 56, flexGrow: 0, marginHorizontal: -space.xl },
  chipRowContent: { gap: space.sm, paddingHorizontal: space.xl, alignItems: "center" },
  chip: {
    height: 36,
    flexShrink: 0,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  chipActive: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  chipText: { fontFamily: fonts.semibold, fontSize: 14, color: c.onSurfaceTertiary },
  chipTextActive: { color: c.onBrandPrimary },
  listContent: { paddingHorizontal: space.xl, paddingTop: space.lg, gap: space.md },
  sectionTitle: { color: c.muted, textTransform: "uppercase", letterSpacing: 0.8, marginTop: space.sm },
  card: {
    backgroundColor: c.surfaceSecondary,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
    borderWidth: 1,
    borderColor: c.border,
    shadowColor: "#000",
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  cardTop: { flexDirection: "row", alignItems: "center", gap: space.md },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: fonts.bold, fontSize: 16 },
  pct: { fontFamily: fonts.extrabold, fontSize: 20 },
  del: { position: "absolute", top: space.lg + 2, right: space.sm, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", gap: space.md, paddingVertical: space.xxl, paddingHorizontal: space.lg },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  fab: {
    position: "absolute",
    right: space.xl,
    minHeight: 56,
    paddingHorizontal: space.xl,
    borderRadius: radius.pill,
    backgroundColor: c.brandPrimary,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  fabText: { fontFamily: fonts.bold, fontSize: 16, color: c.onBrandPrimary },
}));
