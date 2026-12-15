import { useMutation, useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { api, Department, DEPARTMENT_LABEL, StaffMember } from "@/src/api";
import { Sheet } from "@/src/components/sheet";
import { useToast } from "@/src/components/toast";
import { Button, Icon, T, TextField } from "@/src/components/ui";
import { fonts, makeStyles, radius, space, useTheme } from "@/src/theme";

export function AddStaffSheet({
  visible,
  onClose,
  initialDepartment,
}: {
  visible: boolean;
  onClose: () => void;
  initialDepartment?: Department;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState("");
  const [department, setDepartment] = useState<Department>(initialDepartment ?? "keuken");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setName("");
      setError(null);
      setDepartment(initialDepartment ?? "keuken");
    }
  }, [visible, initialDepartment]);

  const mutation = useMutation({
    mutationFn: () => api<StaffMember>("/staff", { method: "POST", body: { name: name.trim(), department } }),
    onSuccess: (s) => {
      qc.invalidateQueries({ queryKey: ["staff"] });
      qc.invalidateQueries({ queryKey: ["overview"] });
      toast(`${s.name} is toegevoegd`);
      onClose();
    },
    onError: (e: Error) => setError(e.message),
  });

  const submit = () => {
    if (!name.trim()) {
      setError("Vul een naam in");
      return;
    }
    mutation.mutate();
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Nieuwe medewerker" testID="add-staff-sheet">
      <View style={{ gap: space.xl }}>
        <TextField
          testID="add-staff-name-input"
          label="Naam"
          placeholder="Bijv. Sanne de Vries"
          value={name}
          onChangeText={(t) => {
            setName(t);
            if (error) setError(null);
          }}
          error={error}
          icon="user-plus"
          autoCapitalize="words"
          autoFocus
          returnKeyType="done"
          onSubmitEditing={submit}
          maxLength={80}
        />
        <View style={{ gap: space.sm }}>
          <T variant="label">Afdeling</T>
          <View style={styles.segment} accessibilityRole="radiogroup">
            {(["keuken", "bediening"] as Department[]).map((d) => {
              const active = d === department;
              return (
                <Pressable
                  key={d}
                  testID={`add-staff-department-${d}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active, checked: active }}
                  accessibilityLabel={`Afdeling ${DEPARTMENT_LABEL[d]}`}
                  onPress={() => setDepartment(d)}
                  style={[styles.option, active && styles.optionActive]}
                >
                  <Icon
                    name={d === "keuken" ? "chef-hat" : "concierge-bell"}
                    size={22}
                    color={active ? colors.onBrandPrimary : colors.onSurfaceTertiary}
                  />
                  <T style={[styles.optionText, { color: active ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>
                    {DEPARTMENT_LABEL[d]}
                  </T>
                </Pressable>
              );
            })}
          </View>
        </View>
        <Button title="Opslaan" icon="check" onPress={submit} loading={mutation.isPending} testID="add-staff-save-button" />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  segment: { flexDirection: "row", gap: space.md },
  option: {
    flex: 1,
    minHeight: 64,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: c.border,
    backgroundColor: c.surfaceTertiary,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: space.sm,
    paddingHorizontal: space.md,
  },
  optionActive: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  optionText: { fontFamily: fonts.semibold },
}));
