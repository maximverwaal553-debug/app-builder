import { useRights } from "@/src/rights";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import "dayjs/locale/nl";
import * as Haptics from "expo-haptics";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Platform, Pressable, RefreshControl, View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, StaffDetail, StaffItem } from "@/src/api";
import { useAuth } from "@/src/auth";
import { CertificateSheet } from "@/src/components/certificate-sheet";
import { DepartmentPicker } from "@/src/components/department-picker";
import { NoteCard } from "@/src/components/note-card";
import { ScreenBackground } from "@/src/components/screen-background";
import { TextSheet } from "@/src/components/edit-sheets";
import { ConfirmSheet, Sheet } from "@/src/components/sheet";
import { useToast } from "@/src/components/toast";
import { Button, DeptBadge, ErrorState, Icon, ProgressBar, T, useDeptColors } from "@/src/components/ui";
import { createCertificatePdf } from "@/src/certificate";
import { useDepartments, useSettings } from "@/src/departments";
import { fonts, makeStyles, radius, space, useTheme } from "@/src/theme";

dayjs.locale("nl");

export default function StaffDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const styles = useStyles();
  const { colors } = useTheme();
  const { canManageStaff } = useRights();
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
          i.id === item.id
            ? { ...i, signed_off: !i.signed_off, signed_at: !i.signed_off ? new Date().toISOString() : null, note: i.signed_off ? null : i.note }
            : i,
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
      const removed = { id: String(id), name: q.data?.name ?? "Medewerker" };
      toast(`${removed.name} is verwijderd`, "success", {
        label: "Ongedaan maken",
        onPress: async () => {
          try {
            await api(`/staff/${removed.id}/restore`, { method: "POST", body: {} });
            qc.invalidateQueries();
            toast(`${removed.name} is teruggezet`);
          } catch (e: any) {
            toast(e.message, "error");
          }
        },
      });
      router.back();
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const [moving, setMoving] = useState(false);
  const [certLoading, setCertLoading] = useState(false);
  const [certOpen, setCertOpen] = useState(false);
  const settings = useSettings();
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

  const [noteItem, setNoteItem] = useState<StaffItem | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [untickItem, setUntickItem] = useState<StaffItem | null>(null);
  const saveNote = useMutation({
    mutationFn: ({ item, note }: { item: StaffItem; note: string }) =>
      api<StaffDetail>(`/staff/${id}/items/${item.id}/note`, { method: "PUT", body: { note } }),
    onSuccess: (d, { note }) => {
      qc.setQueryData(key, d);
      setNoteItem(null);
      toast(note ? "Notitie opgeslagen" : "Notitie verwijderd");
    },
    onError: (e: Error) => setNoteError(e.message),
  });

  const data = q.data;
  const completedAt = data?.completed_at;
  const certDate = useMemo(() => (completedAt ? new Date(completedAt) : new Date()), [completedAt]);
  const accent = useDeptColors(data?.department.color ?? 0).fg;

  if (!authLoading && !user) return <Redirect href="/login" />;

  const onToggle = (item: StaffItem, confirmed = false) => {
    if (item.signed_off && item.note && !confirmed) {
      setUntickItem(item);
      return;
    }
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
            <Icon name="chevron-left" size={26} color={colors.brandPrimary} />
            <T variant="bodyStrong" style={{ color: colors.brandPrimary }}>Personeel</T>
          </Pressable>
        </View>
        {data ? (
          <>
            <View style={{ gap: space.sm }}>
              <T variant="title" testID="staff-detail-name" accessibilityRole="header" numberOfLines={2}>
                {data.name}
              </T>
              <View style={styles.deptRow}>
                <View>
                  <DeptBadge department={data.department} testID="staff-detail-department" />
                </View>
                {canManageStaff ? (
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
                ) : null}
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
                  onPress={() => setCertOpen(true)}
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
              <T style={{ color: colors.muted, textAlign: "center" }}>
                Voeg eerst taken toe in Checklijst. Daarna kun je ze hier afvinken.
              </T>
              <Button
                title={data.department.has_standard ? "Standaardtaken toevoegen" : "Taken toevoegen"}
                icon={data.department.has_standard ? "list-plus" : "plus"}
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
              onNote={() => {
                setNoteError(null);
                setNoteItem(item);
              }}
            />
          )}
          ListFooterComponent={
            !canManageStaff ? undefined : <Button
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
        message={`${data?.name ?? ""} wordt verwijderd. Je kunt deze medewerker 30 dagen terugzetten via Instellingen › Recent verwijderd.`}
        confirmLabel="Verwijderen"
        loading={del.isPending}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => del.mutate()}
      />
      <TextSheet
        visible={!!noteItem}
        onClose={() => setNoteItem(null)}
        title="Notitie bij aftekening"
        label={noteItem?.title ?? "Notitie"}
        placeholder="Bijv. Goed gedaan, nog letten op snelheid"
        initialValue={noteItem?.note ?? ""}
        multiline
        allowEmpty
        maxLength={300}
        loading={saveNote.isPending}
        error={noteError}
        onSubmit={(note) => noteItem && saveNote.mutate({ item: noteItem, note })}
        testID="signoff-note-sheet"
      />
      <ConfirmSheet
        visible={!!untickItem}
        title="Aftekening ongedaan maken?"
        message={`De aftekening van “${untickItem?.title ?? ""}” en de notitie worden verwijderd.`}
        confirmLabel="Ongedaan maken"
        confirmIcon="x"
        onClose={() => setUntickItem(null)}
        onConfirm={() => {
          if (untickItem) onToggle(untickItem, true);
          setUntickItem(null);
        }}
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
      {data ? (
        <CertificateSheet
          visible={certOpen}
          onClose={() => setCertOpen(false)}
          initialName={data.name}
          initialDate={certDate}
          initialManager={user?.name || (user?.email.split("@")[0] ?? "")}
          loading={certLoading}
          hasLogo={!!settings.data?.logo_url}
          canAddLogo={user?.role === "owner"}
          onAddLogo={() => {
            setCertOpen(false);
            router.push("/(tabs)/instellingen");
          }}
          onSubmit={async (v, webWindow) => {
            setCertLoading(true);
            try {
              const logo = v.watermark
                ? await api<{ data_uri: string | null }>("/settings/logo/data-uri").catch(() => ({ data_uri: null }))
                : { data_uri: null };
              const uri = await createCertificatePdf(data, user?.company_name ?? "", logo.data_uri, v, webWindow);
              if (!uri) setCertOpen(false);
              return uri;
            } catch {
              webWindow?.close();
              toast("Certificaat maken mislukt. Probeer het opnieuw.", "error");
              return null;
            } finally {
              setCertLoading(false);
            }
          }}
        />
      ) : null}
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
  onNote,
}: {
  item: StaffItem;
  first: boolean;
  last: boolean;
  accent: string;
  onPress: () => void;
  onNote: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const date = item.signed_at ? dayjs(item.signed_at).format("D MMM YYYY, HH:mm") : null;
  return (
    <View style={[styles.row, first && styles.rowFirst, last && styles.rowLast]}>
      <Pressable
        testID={`checklist-item-${item.id}`}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.signed_off }}
        accessibilityLabel={item.title}
        accessibilityHint={item.signed_off ? `Afgetekend${item.signed_by_name ? ` door ${item.signed_by_name}` : ""} op ${date}. Tik om af te vinken ongedaan te maken.` : "Tik om af te tekenen"}
        onPress={onPress}
        style={({ pressed }) => [styles.rowMain, pressed && { opacity: 0.7 }]}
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
            {item.signed_off ? `Afgetekend${item.signed_by_name ? ` door ${item.signed_by_name}` : ""} op ${date}` : "Nog niet afgetekend"}
          </T>
          {item.signed_off && item.note ? (
            <View style={styles.noteBox}>
              <Icon name="sticky-note" size={14} color={colors.brandSecondary} />
              <T variant="caption" style={styles.noteText} testID={`checklist-item-note-${item.id}`}>
                {item.note}
              </T>
            </View>
          ) : null}
        </View>
        {!item.signed_off ? (
          <View style={styles.tickPill} testID={`checklist-item-tick-${item.id}`}>
            <Icon name="check" size={16} color={colors.onBrandPrimary} />
            <T style={styles.tickPillText}>Afvinken</T>
          </View>
        ) : null}
      </Pressable>
      {item.signed_off ? (
        <Pressable
          testID={`checklist-item-note-button-${item.id}`}
          accessibilityRole="button"
          accessibilityLabel={item.note ? `Notitie bij ${item.title} bewerken` : `Notitie toevoegen bij ${item.title}`}
          onPress={onNote}
          style={({ pressed }) => [styles.noteBtn, pressed && { backgroundColor: colors.surfaceTertiary }]}
        >
          <Icon name={item.note ? "pencil" : "sticky-note"} size={20} color={colors.brandPrimary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  deptRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  rowMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.lg, paddingVertical: space.md, minHeight: 64 },
  noteBox: { flexDirection: "row", gap: space.xs, alignItems: "flex-start", marginTop: space.xs, backgroundColor: c.dept3Tint, borderRadius: radius.sm, padding: space.sm },
  noteText: { flex: 1, color: c.onSurfaceTertiary, fontStyle: "italic" },
  noteBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", marginRight: -space.sm },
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
  changeDeptText: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 18, color: c.brandPrimary },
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
    gap: space.sm,
    minHeight: 64,
    paddingHorizontal: space.lg,
    backgroundColor: c.surfaceSecondary,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: c.border,
  },
  rowFirst: { borderTopWidth: 1, borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md },
  rowLast: { borderBottomWidth: 1, borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md },
  sep: { height: 1, backgroundColor: c.divider, marginLeft: space.lg + 32 + space.lg },
  tickPill: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 36, paddingHorizontal: space.md, borderRadius: 18, backgroundColor: c.brandPrimary },
  tickPillText: { fontFamily: fonts.semibold, fontSize: 14, color: c.onBrandPrimary },
  box: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    borderWidth: 2.5,
    borderColor: c.brandPrimary,
    backgroundColor: c.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
}));
