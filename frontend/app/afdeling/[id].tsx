import { OWNER_ONLY_TASKS, useRights } from "@/src/rights";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ChecklistItem, Department } from "@/src/api";
import { useAuth } from "@/src/auth";
import { DepartmentSheet, TextSheet } from "@/src/components/edit-sheets";
import { NoteCard } from "@/src/components/note-card";
import { ScreenBackground } from "@/src/components/screen-background";
import { ConfirmSheet, Sheet } from "@/src/components/sheet";
import { useToast } from "@/src/components/toast";
import { Button, DeptIcon, ErrorState, Icon, IconName, T } from "@/src/components/ui";
import { fonts, makeStyles, radius, space, useTheme } from "@/src/theme";

type ItemSheet = { mode: "add" } | { mode: "edit"; item: ChecklistItem } | null;

export default function DepartmentManageScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const styles = useStyles();
  const { colors } = useTheme();
  const { canEditTasks } = useRights();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { user, loading: authLoading } = useAuth();
  const deptKey = ["departments", id];
  const itemsKey = ["dept-items", id];
  const dq = useQuery({ queryKey: deptKey, queryFn: () => api<Department>(`/departments/${id}`), enabled: !!user });
  const iq = useQuery({ queryKey: itemsKey, queryFn: () => api<ChecklistItem[]>(`/departments/${id}/items`), enabled: !!user });

  const [itemSheet, setItemSheet] = useState<ItemSheet>(null);
  const [itemError, setItemError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<ChecklistItem | null>(null);
  const [editDept, setEditDept] = useState(false);
  const [deptError, setDeptError] = useState<string | null>(null);
  const [editNote, setEditNote] = useState(false);
  const [deleteDept, setDeleteDept] = useState(false);

  const refreshAll = () => qc.invalidateQueries();

  const patchDept = useMutation({
    mutationFn: (body: Partial<Pick<Department, "name" | "icon" | "note">>) =>
      api<Department>(`/departments/${id}`, { method: "PATCH", body }),
    onSuccess: (d) => {
      qc.setQueryData(deptKey, d);
      refreshAll();
      setEditDept(false);
      setEditNote(false);
      toast("Opgeslagen");
    },
    onError: (e: Error) => setDeptError(e.message),
  });

  const removeDept = useMutation({
    mutationFn: () => api(`/departments/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeleteDept(false);
      toast(`Afdeling ${dq.data?.name ?? ""} is verwijderd`);
      router.back();
      qc.removeQueries({ queryKey: deptKey });
      qc.removeQueries({ queryKey: itemsKey });
      qc.invalidateQueries({ predicate: (query) => query.queryKey[0] !== "dept-items" && !(query.queryKey[0] === "departments" && query.queryKey[1] === id) });
    },
    onError: (e: Error) => {
      setDeleteDept(false);
      toast(e.message, "error");
    },
  });

  const saveItem = useMutation({
    mutationFn: (title: string) =>
      itemSheet?.mode === "edit"
        ? api<ChecklistItem>(`/items/${itemSheet.item.id}`, { method: "PATCH", body: { title } })
        : api<ChecklistItem>(`/departments/${id}/items`, { method: "POST", body: { title } }),
    onSuccess: () => {
      toast(itemSheet?.mode === "edit" ? "Taak aangepast" : "Taak toegevoegd");
      setItemSheet(null);
      refreshAll();
    },
    onError: (e: Error) => setItemError(e.message),
  });

  const deleteItem = useMutation({
    mutationFn: (item: ChecklistItem) => api(`/items/${item.id}`, { method: "DELETE" }),
    onSuccess: () => {
      setToDelete(null);
      toast("Taak verwijderd");
      refreshAll();
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const addStandard = useMutation({
    mutationFn: () => api<{ added: number }>(`/departments/${id}/items/standard`, { method: "POST" }),
    onSuccess: ({ added }) => {
      toast(added === 0 ? "Alle standaardtaken staan er al" : `${added} standaardtaken toegevoegd`);
      refreshAll();
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const reorder = useMutation({
    mutationFn: (ids: string[]) => api<ChecklistItem[]>(`/departments/${id}/items/order`, { method: "PUT", body: { item_ids: ids } }),
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: itemsKey });
      const prev = qc.getQueryData<ChecklistItem[]>(itemsKey);
      if (prev) {
        const map = Object.fromEntries(prev.map((i) => [i.id, i]));
        qc.setQueryData(itemsKey, ids.map((iid, pos) => ({ ...map[iid], order: pos })));
      }
      return { prev };
    },
    onError: (e: Error, _ids, ctx) => {
      if (ctx?.prev) qc.setQueryData(itemsKey, ctx.prev);
      toast(e.message, "error");
    },
    onSuccess: (items) => {
      qc.setQueryData(itemsKey, items);
      qc.invalidateQueries({ queryKey: ["staff"] });
    },
  });

  if (!authLoading && !user) return <Redirect href="/login" />;

  const dept = dq.data;
  const items = iq.data ?? [];

  const move = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= items.length) return;
    const ids = items.map((i) => i.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    reorder.mutate(ids);
  };

  return (
    <ScreenBackground testID="department-manage-screen">
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <Pressable
          testID="department-back-button"
          accessibilityRole="button"
          accessibilityLabel="Terug"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/checklijst"))}
          style={({ pressed }) => [styles.back, pressed && { opacity: 0.6 }]}
        >
          <Icon name="chevron-left" size={26} color={colors.brandPrimary} />
          <T variant="bodyStrong" style={{ color: colors.brandPrimary }}>Checklijst</T>
        </Pressable>
        {dept ? (
          <View style={styles.titleRow}>
            <DeptIcon department={dept} />
            <View style={{ flex: 1 }}>
              <T variant="title" numberOfLines={2} testID="department-name" accessibilityRole="header">
                {dept.name}
              </T>
              <T variant="caption" testID="department-counts">
                {items.length} {items.length === 1 ? "taak" : "taken"} · {dept.staff_count}{" "}
                {dept.staff_count === 1 ? "medewerker" : "medewerkers"}
              </T>
            </View>
            {canEditTasks ? (
            <Pressable
              testID="department-edit-button"
              accessibilityRole="button"
              accessibilityLabel="Naam en pictogram wijzigen"
              onPress={() => {
                setDeptError(null);
                setEditDept(true);
              }}
              style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: colors.surfaceTertiary }]}
            >
              <Icon name="pencil" size={20} color={colors.brandPrimary} />
            </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>

      {authLoading || dq.isLoading || iq.isLoading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: space.xxl }} testID="department-loading" />
      ) : dq.isError || iq.isError ? (
        <ErrorState
          message={((dq.error ?? iq.error) as Error).message}
          onRetry={() => {
            dq.refetch();
            iq.refetch();
          }}
          testID="department-error"
        />
      ) : dept ? (
        <FlatList
          testID="department-items-list"
          data={items}
          keyExtractor={(i) => i.id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.xl }]}
          refreshControl={
            <RefreshControl
              refreshing={iq.isRefetching}
              onRefresh={() => {
                dq.refetch();
                iq.refetch();
              }}
              tintColor={colors.brandPrimary}
            />
          }
          ListHeaderComponent={
            <View style={{ gap: space.lg, marginBottom: space.md }}>
              <NoteCard
                note={dept.note}
                testID="department-note"
                onEdit={
                  canEditTasks
                    ? () => {
                        setDeptError(null);
                        setEditNote(true);
                      }
                    : undefined
                }
              />
              {!canEditTasks ? (
                <T variant="caption" testID="department-owner-only-note">
                  {OWNER_ONLY_TASKS}
                </T>
              ) : null}
              <View style={styles.sectionRow}>
                <T variant="label" style={styles.sectionTitle}>
                  Taken
                </T>
                {canEditTasks ? (
                <Button
                  title="Taak toevoegen"
                  icon="plus"
                  onPress={() => {
                    setItemError(null);
                    setItemSheet({ mode: "add" });
                  }}
                  style={styles.addBtn}
                  testID="add-item-button"
                />
                ) : null}
              </View>
              {canEditTasks && dept.has_standard && items.length > 0 ? (
                <Button
                  title="Standaardtaken toevoegen"
                  icon="list-plus"
                  variant="secondary"
                  loading={addStandard.isPending}
                  onPress={() => addStandard.mutate()}
                  testID="add-standard-items-button"
                />
              ) : null}
            </View>
          }
          ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
          ListEmptyComponent={
            <View style={styles.empty} testID="department-items-empty">
              <Icon name="list-checks" size={32} color={colors.brandPrimary} />
              <T variant="bodyStrong" style={{ textAlign: "center" }}>
                Nog geen taken – voeg je eerste taak toe
              </T>
              <T style={{ color: colors.muted, textAlign: "center" }}>
                {dept.has_standard
                  ? `Begin snel met de standaardlijst voor ${dept.name}, en pas die daarna naar wens aan.`
                  : "Bijvoorbeeld “Mise en place voorbereiden” of “Gasten ontvangen”."}
              </T>
              {canEditTasks && dept.has_standard ? (
                <Button
                  title="Standaardtaken toevoegen"
                  icon="list-plus"
                  loading={addStandard.isPending}
                  onPress={() => addStandard.mutate()}
                  style={{ alignSelf: "stretch" }}
                  testID="empty-add-standard-items-button"
                />
              ) : null}
            </View>
          }
          renderItem={({ item, index }) => (
            <View style={styles.row} testID={`item-row-${item.id}`}>
              <Pressable
                testID={`item-edit-${item.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Taak ${index + 1}: ${item.title}. Tik om te bewerken`}
                disabled={!canEditTasks}
                onPress={() => {
                  setItemError(null);
                  setItemSheet({ mode: "edit", item });
                }}
                style={({ pressed }) => [styles.rowMain, pressed && { opacity: 0.7 }]}
              >
                <View style={styles.num}>
                  <T style={styles.numText}>{index + 1}</T>
                </View>
                <T variant="bodyStrong" style={{ flex: 1 }} testID={`item-title-${item.id}`}>
                  {item.title}
                </T>
              </Pressable>
              {canEditTasks ? (
                <>
              <RowButton icon="arrow-up" label={`${item.title} omhoog`} disabled={index === 0} onPress={() => move(index, -1)} testID={`item-up-${item.id}`} />
              <RowButton
                icon="arrow-down"
                label={`${item.title} omlaag`}
                disabled={index === items.length - 1}
                onPress={() => move(index, 1)}
                testID={`item-down-${item.id}`}
              />
              <RowButton icon="trash-2" label={`${item.title} verwijderen`} onPress={() => setToDelete(item)} testID={`item-delete-${item.id}`} danger />
                </>
              ) : null}
            </View>
          )}
          ListFooterComponent={
            !canEditTasks ? undefined : <Button
              title="Afdeling verwijderen"
              icon="trash-2"
              variant="danger"
              onPress={() => setDeleteDept(true)}
              style={{ marginTop: space.xxl }}
              testID="department-delete-button"
            />
          }
        />
      ) : null}

      <TextSheet
        visible={!!itemSheet}
        onClose={() => setItemSheet(null)}
        title={itemSheet?.mode === "edit" ? "Taak bewerken" : "Nieuwe taak"}
        label="Omschrijving"
        placeholder="Bijv. Koelcel controleren volgens FIFO"
        initialValue={itemSheet?.mode === "edit" ? itemSheet.item.title : ""}
        maxLength={160}
        loading={saveItem.isPending}
        error={itemError}
        onSubmit={(v) => saveItem.mutate(v)}
        testID="item-sheet"
      />
      <TextSheet
        visible={editNote}
        onClose={() => setEditNote(false)}
        title="Uitleg bij afdeling"
        label="Uitleg (optioneel)"
        placeholder="Bijv. Vraag bij twijfel altijd de chef. Messen liggen in de rechterla."
        initialValue={dept?.note ?? ""}
        multiline
        allowEmpty
        maxLength={600}
        loading={patchDept.isPending}
        error={deptError}
        onSubmit={(note) => patchDept.mutate({ note })}
        testID="note-sheet"
      />
      <DepartmentSheet
        visible={editDept}
        onClose={() => setEditDept(false)}
        title="Afdeling bewerken"
        initialName={dept?.name}
        initialIcon={dept?.icon}
        loading={patchDept.isPending}
        error={deptError}
        onSubmit={(name, icon) => patchDept.mutate({ name, icon })}
      />
      <ConfirmSheet
        visible={!!toDelete}
        title="Taak verwijderen?"
        message={`“${toDelete?.title ?? ""}” wordt verwijderd, inclusief alle aftekeningen van medewerkers. De voortgang wordt opnieuw berekend.`}
        confirmLabel="Verwijderen"
        loading={deleteItem.isPending}
        onClose={() => setToDelete(null)}
        onConfirm={() => toDelete && deleteItem.mutate(toDelete)}
      />
      {dept && dept.staff_count > 0 ? (
        <Sheet visible={deleteDept} onClose={() => setDeleteDept(false)} title="Kan niet verwijderen" testID="department-delete-blocked">
          <View style={{ gap: space.lg }}>
            <T>
              Er {dept.staff_count === 1 ? "is nog 1 medewerker" : `zijn nog ${dept.staff_count} medewerkers`} gekoppeld aan {dept.name}.
              Verplaats ze eerst naar een andere afdeling (open de medewerker en tik op “Wijzigen”) of verwijder ze. Daarna kun je
              deze afdeling verwijderen.
            </T>
            <Button
              title="Naar personeel"
              icon="users"
              onPress={() => {
                setDeleteDept(false);
                router.push({ pathname: "/(tabs)/personeel", params: { afdeling: dept.id } });
              }}
              testID="department-delete-blocked-go-staff"
            />
            <Button title="Sluiten" variant="ghost" onPress={() => setDeleteDept(false)} testID="department-delete-blocked-close" />
          </View>
        </Sheet>
      ) : (
        <ConfirmSheet
          visible={deleteDept}
          title="Afdeling verwijderen?"
          message={`${dept?.name ?? ""} en alle ${items.length} taken worden definitief verwijderd.`}
          confirmLabel="Verwijderen"
          loading={removeDept.isPending}
          onClose={() => setDeleteDept(false)}
          onConfirm={() => removeDept.mutate()}
        />
      )}
    </ScreenBackground>
  );
}

function RowButton({
  icon,
  label,
  onPress,
  disabled,
  danger,
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  testID: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.iconBtn, disabled && { opacity: 0.3 }, pressed && { backgroundColor: colors.surfaceTertiary }]}
    >
      <Icon name={icon} size={20} color={danger ? colors.error : colors.brandPrimary} />
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  header: { paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.md, borderBottomWidth: 1, borderBottomColor: c.divider },
  back: { flexDirection: "row", alignItems: "center", minHeight: 44, alignSelf: "flex-start", paddingRight: space.md, marginLeft: -space.sm, gap: 2 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  list: { paddingHorizontal: space.xl, paddingTop: space.lg },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, flexWrap: "wrap" },
  sectionTitle: { color: c.muted, textTransform: "uppercase", letterSpacing: 0.8 },
  addBtn: { minHeight: 44, paddingHorizontal: space.lg, paddingVertical: space.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: c.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    paddingRight: space.xs,
  },
  rowMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 60, paddingVertical: space.md, paddingLeft: space.lg },
  num: { width: 28, height: 28, borderRadius: 14, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  numText: { fontFamily: fonts.bold, fontSize: 13, color: c.onSurfaceTertiary },
  empty: {
    alignItems: "center",
    gap: space.md,
    padding: space.xl,
    borderRadius: radius.md,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
  },
}));
