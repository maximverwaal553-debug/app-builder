import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";

import { api, ApiError } from "@/src/api";
import { useAuth } from "@/src/auth";
import { DepartmentPicker } from "@/src/components/department-picker";
import { useShowLimitSheet } from "@/src/components/limit-sheet";
import { useRights } from "@/src/rights";
import { Sheet } from "@/src/components/sheet";
import { useToast } from "@/src/components/toast";
import { Button, Icon, T } from "@/src/components/ui";
import { useDepartments } from "@/src/departments";
import { makeStyles, radius, space, useTheme } from "@/src/theme";

type TrashStaff = { id: string; name: string; department_id: string; department_name: string | null; days_left: number; deleted_by: string | null };
type TrashMember = { id: string; name: string; email: string; days_left: number };
type Trash = { staff: TrashStaff[]; members: TrashMember[] };

const daysText = (n: number) => `Nog ${n} ${n === 1 ? "dag" : "dagen"} terug te zetten`;

/** "Recent verwijderd": staff for everyone, removed leidinggevenden only for the owner (the backend filters). */
export function RecentlyDeletedCard() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const { departments } = useDepartments();
  const q = useQuery({ queryKey: ["trash"], queryFn: () => api<Trash>("/trash") });
  const [pickFor, setPickFor] = useState<TrashStaff | null>(null);
  const [deptId, setDeptId] = useState<string | undefined>();
  const showLimit = useShowLimitSheet();
  const { canManageStaff } = useRights();

  const restoreStaff = useMutation({
    mutationFn: ({ s, department_id }: { s: TrashStaff; department_id?: string }) =>
      api(`/staff/${s.id}/restore`, { method: "POST", body: department_id ? { department_id } : {} }),
    onSuccess: (_, { s }) => {
      qc.invalidateQueries();
      setPickFor(null);
      toast(`${s.name} is teruggezet`);
    },
    onError: (e: Error, { s }) => {
      if (e instanceof ApiError && e.status === 402) {
        setPickFor(null);
        showLimit();
      } else if (e instanceof ApiError && e.status === 409) {
        setDeptId(undefined);
        setPickFor(s);
      } else toast(e.message, "error");
    },
  });

  const restoreMember = useMutation({
    mutationFn: (m: TrashMember) => api(`/team/${m.id}/restore`, { method: "POST" }),
    onSuccess: (_, m) => {
      qc.invalidateQueries({ queryKey: ["trash"] });
      qc.invalidateQueries({ queryKey: ["team"] });
      toast(`${m.name || m.email} kan weer inloggen`);
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const staff = q.data?.staff ?? [];
  const members = user?.role === "owner" ? (q.data?.members ?? []) : [];

  return (
    <View style={styles.card} testID="recently-deleted-card">
      <T variant="label" style={styles.cardTitle}>
        Recent verwijderd
      </T>
      <T style={{ color: colors.muted }}>
        Verwijderde personen blijven 30 dagen bewaard, met hun aftekeningen (zolang hun afdeling bestaat). Daarna worden ze
        definitief verwijderd.
      </T>
      {q.data && !staff.length && !members.length ? (
        <T variant="caption" testID="recently-deleted-empty">
          Er is niets recent verwijderd.
        </T>
      ) : null}
      {staff.map((s) => (
        <Row
          key={s.id}
          icon="user"
          title={s.name}
          subtitle={`${s.department_name ?? "Afdeling verwijderd"} · ${daysText(s.days_left)}`}
          loading={restoreStaff.isPending && restoreStaff.variables?.s.id === s.id}
          onRestore={canManageStaff ? () => restoreStaff.mutate({ s }) : undefined}
          testID={`deleted-staff-${s.id}`}
        />
      ))}
      {members.map((m) => (
        <Row
          key={m.id}
          icon="user-cog"
          title={`${m.name || m.email} · Leidinggevende`}
          subtitle={daysText(m.days_left)}
          loading={restoreMember.isPending && restoreMember.variables?.id === m.id}
          onRestore={() => restoreMember.mutate(m)}
          testID={`deleted-member-${m.id}`}
        />
      ))}

      <Sheet visible={!!pickFor} onClose={() => setPickFor(null)} title="Kies een afdeling" testID="restore-department-sheet">
        <View style={{ gap: space.lg }}>
          <T style={{ color: colors.muted }}>
            De afdeling van {pickFor?.name} bestaat niet meer, dus de aftekeningen van die afdeling zijn ook weg. In welke afdeling
            wil je deze medewerker terugzetten?
          </T>
          <DepartmentPicker departments={departments} value={deptId} onChange={setDeptId} testIDPrefix="restore-department" />
          <Button
            title="Terugzetten"
            icon="rotate-ccw"
            disabled={!deptId}
            loading={restoreStaff.isPending}
            onPress={() => pickFor && deptId && restoreStaff.mutate({ s: pickFor, department_id: deptId })}
            testID="restore-department-confirm-button"
          />
        </View>
      </Sheet>
    </View>
  );
}

function Row({
  icon,
  title,
  subtitle,
  loading,
  onRestore,
  testID,
}: {
  icon: "user" | "user-cog";
  title: string;
  subtitle: string;
  loading: boolean;
  onRestore?: () => void;
  testID: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.row} testID={testID}>
      <View style={styles.avatar}>
        <Icon name={icon} size={18} color={colors.brandPrimary} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T variant="bodyStrong" numberOfLines={2}>
          {title}
        </T>
        <T variant="caption">
          {subtitle}
        </T>
      </View>
      {onRestore ? (
        <Button title="Terugzetten" variant="secondary" loading={loading} onPress={onRestore} style={styles.restoreBtn} testID={`${testID}-restore-button`} />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.surfaceSecondary, borderRadius: radius.lg, padding: space.lg, gap: space.md, borderWidth: 1, borderColor: c.border },
  cardTitle: { color: c.muted, textTransform: "uppercase", letterSpacing: 0.8 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 52, borderTopWidth: 1, borderTopColor: c.divider, paddingTop: space.md },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  restoreBtn: { minHeight: 44, paddingHorizontal: space.md, paddingVertical: space.xs },
}));
