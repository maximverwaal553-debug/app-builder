import { useMutation, useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { api, ApiError, StaffMember } from "@/src/api";
import { DepartmentPicker } from "@/src/components/department-picker";
import { useShowLimitSheet } from "@/src/components/limit-sheet";
import { Sheet } from "@/src/components/sheet";
import { useToast } from "@/src/components/toast";
import { Button, T, TextField } from "@/src/components/ui";
import { useDepartments } from "@/src/departments";
import { space, useTheme } from "@/src/theme";

export function AddStaffSheet({
  visible,
  onClose,
  initialDepartmentId,
  onManageDepartments,
}: {
  visible: boolean;
  onClose: () => void;
  initialDepartmentId?: string;
  onManageDepartments: () => void;
}) {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const showLimit = useShowLimitSheet();
  const toast = useToast();
  const { departments } = useDepartments();
  const [name, setName] = useState("");
  const [departmentId, setDepartmentId] = useState<string | undefined>(initialDepartmentId);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setName("");
      setError(null);
      setDepartmentId(initialDepartmentId ?? departments[0]?.id);
    }
  }, [visible, initialDepartmentId, departments]);

  const mutation = useMutation({
    mutationFn: () => api<StaffMember>("/staff", { method: "POST", body: { name: name.trim(), department_id: departmentId } }),
    onSuccess: (s) => {
      qc.invalidateQueries();
      toast(`${s.name} is toegevoegd`);
      onClose();
    },
    onError: (e: Error) => {
      if (e instanceof ApiError && e.status === 402) {
        onClose();
        showLimit();
      } else setError(e.message);
    },
  });

  const submit = () => {
    if (!name.trim()) {
      setError("Vul een naam in");
      return;
    }
    if (!departmentId) {
      setError("Kies een afdeling");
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
          {departments.length ? (
            <DepartmentPicker departments={departments} value={departmentId} onChange={setDepartmentId} testIDPrefix="add-staff-department" />
          ) : (
            <Pressable
              testID="add-staff-no-departments"
              accessibilityRole="button"
              onPress={() => {
                onClose();
                onManageDepartments();
              }}
              style={{ minHeight: 48, justifyContent: "center" }}
            >
              <T style={{ color: colors.brandPrimary }}>Je hebt nog geen afdelingen. Tik hier om er een aan te maken.</T>
            </Pressable>
          )}
        </View>
        <Button title="Opslaan" icon="check" onPress={submit} loading={mutation.isPending} testID="add-staff-save-button" />
      </View>
    </Sheet>
  );
}
