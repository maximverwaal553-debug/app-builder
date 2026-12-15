import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import "dayjs/locale/nl";
import * as Haptics from "expo-haptics";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, Platform, Pressable, RefreshControl, View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, StaffDetail, StaffItem } from "@/src/api";
import { useAuth } from "@/src/auth";
import { DepartmentPicker } from "@/src/components/department-picker";
import { NoteCard } from "@/src/components/note-card";
import { ScreenBackground } from "@/src/components/screen-background";
import { ConfirmSheet, Sheet } from "@/src/components/sheet";
import { useToast } from "@/src/components/toast";
import { Button, DeptBadge, ErrorState, Icon, ProgressBar, T, useDeptColors } from "@/src/components/ui";
import { shareCertificate } from "@/src/certificate";
import { useDepartments } from "@/src/departments";
import { fonts, makeStyles, radius, space, useTheme } from "@/src/theme";

dayjs.locale("nl");

export default function StaffDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const key = ["staff", id];
  const { user, loading: authLoading } = useAuth();
  const q = useQuery({ queryKey: key, queryFn: () => api<StaffDetail>(`/staff/${id}`), enabled: !!user });

  const toggle = useMutation({
    mutationFn: (item: StaffItem) =>
      api<StaffDetail>(`/staff/${id}/items/${item.id}`, { method: "PUT", body: { checked: !item.signed_off } }),
    onMutate: async (item) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<StaffDetail>(key);
      if (prev) {
        const items = prev.items.map((i) =>
          i.id === item.id ? { ...i, signed_off: !i.signed_off, signed_at: !i.signed_off ? new Date().toISOString() : null } : i,
        );
        const completed = items.filter((i) => i.signed_off).length;
        qc.setQueryData<StaffDetail>(key, {
          ...prev,
          items,
          completed,
          completed_at: item.signed_off ? null : prev.completed_at,
          percent: prev.total ? Math.round((completed * 100) / prev.total) : 0,
        });
      }
      return { prev };
    },
    onError: (e: Error, _item, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev);
      toast(e.message, "error");
    },
    onSuccess: (data, _item, ctx) => {
      if (data.completed_at && !ctx?.prev?.completed_at && Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      qc.setQueryData(key, data);
      qc.invalidateQueries({ queryKey: ["staff"], exact: true });
      qc.invalidateQueries({ queryKey: ["overview"] });
    },
  });

  const del = useMutation({
    mutationFn: () => api(`/staff/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.removeQueries({ queryKey: key });
      qc.invalidateQueries();
      setConfirmDelete(false);
      toast(`${q.data?.name ?? "Medewerker"} is verwijderd`);
      router.back();
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const [moving, setMoving] = useState(false);
  const [certLoading, setCertLoading] = useState(false);
  const [moveTo, setMoveTo] = useState<string | undefined>();
  const { departments } = useDepartments();
  const move = useMutation({
    mutationFn: (departmentId: string) => api<StaffDetail>(`/staff/${id}`, { method: "PATCH", body: { department_id: departmentId } }),
    onSuccess: (d) => {
      qc.setQueryData(key, d);
      qc.invalidateQueries();
      setMoving(false);
      toast(`${d.name} staat nu bij ${d.department.name}`);
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const data = q.data;
  const accent = useDeptColors(data?.department.color ?? 0).fg;

  if (!authLoading && !user) return <Redirect href="/login" />;

  const onToggle = (item: StaffItem) => {
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    toggle.mutate(item);
  };

  return (
    <ScreenBackground testID="staff-detail-screen">
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <View style={styles.nav}>
          <Pressable
            testID="staff-detail-back-button"
            accessibilityRole="button"
            accessibilityLabel="Terug"
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/personeel"))}
            style={({ pressed }) => [styles.back, pressed && { opacity: 0.6 }]}
          >
            <Icon name="chevron-left" size={26} color={colors.onSurface} />
            <T variant="bodyStrong">Personeel</T>
          </Pressable>
        </View>
        {data ? (
          <>
            <View style={{ gap: space.sm }}>
              <T variant="title" testID="staff-detail-name" accessibilityRole="header" numberOfLines={2}>
                {data.name}
              </T>
              <View style={styles.deptRow}>
                <DeptBadge department={data.department} testID="staff-detail-department" />
                <Pressable
                  testID="staff-detail-change-department"
                  accessibilityRole="button"
                  accessibilityLabel="Afdeling wijzigen"
                  onPress={() => {
                    setMoveTo(data.department_id);
                    setMoving(true);
                  }}
                  style={styles.changeDept}
                >
                  <T style={styles.changeDeptText}>Wijzigen</T>
                </Pressable>
              </View>
            </View>
            <View style={styles.progressCard}>
              <View style={styles.progressRow}>
                <T style={[styles.bigPct, { color: accent }]} testID="staff-detail-percent">
                  {data.percent}%
                </T>
                <T variant="caption" testID="staff-detail-count" style={{ flex: 1, textAlign: "right" }}>
                  {data.completed} van {data.total} afgetekend
                </T>
              </View>
              <ProgressBar percent={data.percent} color={accent} height={10} testID="staff-detail-progress-bar" />
            </View>
          </>
        ) : null}
      </View>

      {authLoading || q.isLoading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: space.xxl }} testID="staff-detail-loading" />
      ) : q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => { q.refetch(); }} testID="staff-detail-error" />
      ) : data ? (
        <FlatList
          testID="checklist"
          data={data.items}
          keyExtractor={(i) => i.id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.xl }]}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brandPrimary} />}
          ListHeaderComponent={
            <View style={{ gap: space.md }}>
              {data.completed_at ? (
                <CertificateCard
                  name={data.name}
                  date={dayjs(data.completed_at).format("D MMMM YYYY")}
                  loading={certLoading}
                  onPress={async () => {
                    setCertLoading(true);
                    try {
                      await shareCertificate(data, user?.company_name ?? "");
                    } catch {
                      toast("Certificaat maken mislukt. Probeer het opnieuw.", "error");
                    } finally {
                      setCertLoading(false);
                    }
                  }}
                />
              ) : null}
              {data.department.note ? <NoteCard note={data.department.note} testID="staff-detail-note" /> : null}
              <T variant="label" style={styles.listTitle}>
                Checklijst {data.department.name}
              </T>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.empty} testID="staff-detail-empty">
              <Icon name="list-checks" size={32} color={colors.brandPrimary} />
              <T variant="bodyStrong" style={{ textAlign: "center" }}>
                Nog geen taken voor {data.department.name}
              </T>
              <Button
                title="Taken toevoegen"
                icon="plus"
                variant="secondary"
                onPress={() => router.push(`/afdeling/${data.department_id}`)}
                testID="staff-detail-manage-items"
              />
            </View>
          }
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          renderItem={({ item, index }) => (
            <ChecklistRow
              item={item}
              first={index === 0}
              last={index === data.items.length - 1}
              accent={accent}
              onPress={() => onToggle(item)}
            />
          )}
          ListFooterComponent={
            <Button
              title="Medewerker verwijderen"
              icon="trash-2"
              variant="danger"
              onPress={() => setConfirmDelete(true)}
              style={{ marginTop: space.xl }}
              testID="staff-detail-delete-button"
            />
          }
        />
      ) : null}

      <ConfirmSheet
        visible={confirmDelete}
        title="Medewerker verwijderen?"
        message={`${data?.name ?? ""} en alle afgetekende onderdelen worden definitief verwijderd.`}
        confirmLabel="Verwijderen"
        loading={del.isPending}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => del.mutate()}
      />
      <Sheet visible={moving} onClose={() => setMoving(false)} title="Afdeling wijzigen" testID="move-department-sheet">
        <View style={{ gap: space.lg }}>
          <T style={{ color: colors.muted }}>Afgetekende taken blijven bewaard als je later terugwisselt.</T>
          <DepartmentPicker departments={departments} value={moveTo} onChange={setMoveTo} testIDPrefix="move-department" />
          <Button
            title="Opslaan"
            icon="check"
            loading={move.isPending}
            disabled={!moveTo || moveTo === data?.department_id}
            onPress={() => moveTo && move.mutate(moveTo)}
            testID="move-department-save-button"
          />
        </View>
      </Sheet>
    </ScreenBackground>
  );
}

function CertificateCard({ name, date, loading, onPress }: { name: string; date: string; loading: boolean; onPress: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Animated.View entering={ZoomIn.springify().damping(14)} style={styles.cert} testID="certificate-card">
      <View style={styles.certHead}>
        <View style={styles.certSeal}>
          <Icon name="award" size={26} color={colors.onBrandPrimary} />
        </View>
        <View style={{ flex: 1 }}>
          <T style={styles.certTitle}>Volledig opgeleid!</T>
          <T style={styles.certSub}>
            {name} heeft alles afgerond op {date}.
          </T>
        </View>
      </View>
      <Pressable
        testID="certificate-button"
        accessibilityRole="button"
        accessibilityLabel={`Certificaat voor ${name} maken en delen`}
        accessibilityState={{ busy: loading }}
        disabled={loading}
        onPress={onPress}
        style={({ pressed }) => [styles.certBtn, pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] }]}
      >
        {loading ? (
          <ActivityIndicator color={colors.brandPrimary} />
        ) : (
          <>
            <Icon name="share-2" size={20} color={colors.brandPrimary} />
            <T style={styles.certBtnText}>Certificaat</T>
          </>
        )}
      </Pressable>
    </Animated.View>
  );
}

function ChecklistRow({
  item,
  first,
  last,
  accent,
  onPress,
}: {
  item: StaffItem;
  first: boolean;
  last: boolean;
  accent: string;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const date = item.signed_at ? dayjs(item.signed_at).format("D MMM YYYY, HH:mm") : null;
  return (
    <Pressable
      testID={`checklist-item-${item.id}`}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: item.signed_off }}
      accessibilityLabel={item.title}
      accessibilityHint={item.signed_off ? `Afgetekend op ${date}. Tik om af te vinken ongedaan te maken.` : "Tik om af te tekenen"}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        first && styles.rowFirst,
        last && styles.rowLast,
        pressed && { backgroundColor: colors.surfaceTertiary },
      ]}
    >
      <View
        testID={`checklist-item-checkbox-${item.id}`}
        style={[styles.box, item.signed_off && { backgroundColor: accent, borderColor: accent }]}
      >
        {item.signed_off ? <Icon name="check" size={20} color={colors.onBrandPrimary} /> : null}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T variant="bodyStrong" style={item.signed_off ? { color: colors.onSurfaceTertiary } : undefined}>
          {item.title}
        </T>
        <T variant="caption" testID={`checklist-item-date-${item.id}`} style={item.signed_off ? { color: colors.success } : undefined}>
          {item.signed_off ? `Afgetekend op ${date}` : "Nog niet afgetekend"}
        </T>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  deptRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  cert: { backgroundColor: c.brandPrimary, borderRadius: radius.lg, padding: space.lg, gap: space.lg },
  certHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  certSeal: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: c.bediening,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: c.onBrandPrimary,
  },
  certTitle: { fontFamily: fonts.extrabold, fontSize: 20, lineHeight: 26, color: c.onBrandPrimary },
  certSub: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: c.onBrandPrimary, opacity: 0.92 },
  certBtn: {
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: c.surfaceSecondary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
  },
  certBtnText: { fontFamily: fonts.bold, fontSize: 16, color: c.brandPrimary },
  changeDept: { minHeight: 44, justifyContent: "center", paddingHorizontal: space.sm },
  changeDeptText: { fontFamily: fonts.semibold, fontSize: 14, color: c.brandPrimary },
  empty: {
    alignItems: "center",
    gap: space.md,
    padding: space.xl,
    borderRadius: radius.md,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
  },
  header: {
    paddingHorizontal: space.xl,
    paddingBottom: space.lg,
    gap: space.md,
    borderBottomWidth: 1,
    borderBottomColor: c.divider,
  },
  nav: { flexDirection: "row", alignItems: "center" },
  back: { flexDirection: "row", alignItems: "center", minHeight: 44, paddingRight: space.md, marginLeft: -space.sm, gap: 2 },
  progressCard: {
    backgroundColor: c.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    padding: space.lg,
    gap: space.md,
  },
  progressRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  bigPct: { fontFamily: fonts.extrabold, fontSize: 28, lineHeight: 34 },
  list: { paddingHorizontal: space.xl, paddingTop: space.lg },
  listTitle: { color: c.muted, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: space.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
    minHeight: 64,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: c.surfaceSecondary,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: c.border,
  },
  rowFirst: { borderTopWidth: 1, borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md },
  rowLast: { borderBottomWidth: 1, borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md },
  sep: { height: 1, backgroundColor: c.divider, marginLeft: space.lg + 28 + space.lg },
  box: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
}));
