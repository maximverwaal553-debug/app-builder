import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Switch, View } from "react-native";

import { api, Settings } from "@/src/api";
import { useToast } from "@/src/components/toast";
import { T } from "@/src/components/ui";
import { useSettings } from "@/src/departments";
import { makeStyles, radius, space, useTheme } from "@/src/theme";

/** Owner-only: may leidinggevenden add/edit/delete/restore staff? Default off. */
export function StaffPermissionCard() {
  const styles = useStyles();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const settings = useSettings();
  const value = !!settings.data?.managers_manage_staff;
  const save = useMutation({
    mutationFn: (v: boolean) => api<Settings>("/settings/staff-permission", { method: "PUT", body: { managers_manage_staff: v } }),
    onSuccess: (s) => {
      qc.setQueryData(["settings"], s);
      toast(s.managers_manage_staff ? "Leidinggevenden mogen nu medewerkers beheren" : "Alleen jij beheert nu medewerkers");
    },
    onError: (e: Error) => toast(e.message, "error"),
  });
  return (
    <View style={styles.card} testID="staff-permission-card">
      <T variant="label" style={styles.cardTitle}>
        Rechten
      </T>
      <View style={styles.row}>
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="bodyStrong">Leidinggevenden mogen medewerkers beheren</T>
          <T variant="caption">Toevoegen, wijzigen, verwijderen en terugzetten. Uit: alleen jij als hoofdgebruiker.</T>
        </View>
        <Switch
          testID="staff-permission-switch"
          accessibilityLabel="Leidinggevenden mogen medewerkers beheren"
          value={value}
          disabled={!settings.data || save.isPending}
          onValueChange={(v) => save.mutate(v)}
          trackColor={{ false: colors.borderStrong, true: colors.brandPrimary }}
          thumbColor={colors.surfaceSecondary}
          ios_backgroundColor={colors.borderStrong}
          // react-native-web uses its own teal thumb color unless activeThumbColor is set.
          {...({ activeThumbColor: colors.surfaceSecondary } as object)}
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.surfaceSecondary, borderRadius: radius.lg, padding: space.lg, gap: space.md, borderWidth: 1, borderColor: c.border },
  cardTitle: { color: c.muted, textTransform: "uppercase", letterSpacing: 0.8 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
}));
