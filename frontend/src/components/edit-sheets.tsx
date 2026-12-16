import React, { useEffect, useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { Sheet } from "@/src/components/sheet";
import { Button, Icon, IconName, T, TextField } from "@/src/components/ui";
import { DEPT_ICON_CHOICES } from "@/src/departments";
import { makeStyles, radius, space, useTheme } from "@/src/theme";

// Create / edit a department: name + icon.
export function DepartmentSheet({
  visible,
  onClose,
  title,
  initialName = "",
  initialIcon = "clipboard-list",
  loading,
  error,
  onSubmit,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  initialName?: string;
  initialIcon?: string;
  loading?: boolean;
  error?: string | null;
  onSubmit: (name: string, icon: string) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [name, setName] = useState(initialName);
  const [icon, setIcon] = useState(initialIcon);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setName(initialName);
      setIcon(initialIcon);
      setLocalError(null);
    }
  }, [visible, initialName, initialIcon]);

  const submit = () => {
    if (!name.trim()) {
      setLocalError("Vul een naam in");
      return;
    }
    onSubmit(name.trim(), icon);
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={title} testID="department-sheet">
      <View style={{ gap: space.xl }}>
        <TextField
          testID="department-name-input"
          label="Naam afdeling"
          placeholder="Bijv. Bar of Afwas"
          value={name}
          onChangeText={(t) => {
            setName(t);
            setLocalError(null);
          }}
          error={localError ?? error}
          autoCapitalize="sentences"
          autoFocus
          maxLength={40}
          returnKeyType="done"
          onSubmitEditing={submit}
        />
        <View style={{ gap: space.sm }}>
          <T variant="label">Pictogram</T>
          <View style={styles.grid} accessibilityRole="radiogroup">
            {DEPT_ICON_CHOICES.map((ic) => {
              const active = ic === icon;
              return (
                <Pressable
                  key={ic}
                  testID={`department-icon-${ic}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active, checked: active }}
                  accessibilityLabel={`Pictogram ${ic}`}
                  onPress={() => setIcon(ic)}
                  style={[styles.icon, active && styles.iconActive]}
                >
                  <Icon name={ic as IconName} size={22} color={active ? colors.onBrandPrimary : colors.onSurfaceTertiary} />
                </Pressable>
              );
            })}
          </View>
        </View>
        <Button title="Opslaan" icon="check" onPress={submit} loading={loading} testID="department-save-button" />
      </View>
    </Sheet>
  );
}

// Single text field sheet (task title, department note).
export function TextSheet({
  visible,
  onClose,
  title,
  label,
  placeholder,
  initialValue = "",
  multiline,
  maxLength,
  allowEmpty,
  loading,
  error,
  onSubmit,
  testID,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  label: string;
  placeholder?: string;
  initialValue?: string;
  multiline?: boolean;
  maxLength: number;
  allowEmpty?: boolean;
  loading?: boolean;
  error?: string | null;
  onSubmit: (value: string) => void;
  testID: string;
}) {
  const { colors } = useTheme();
  const [value, setValue] = useState(initialValue);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setValue(initialValue);
      setLocalError(null);
    }
  }, [visible, initialValue]);

  const submit = () => {
    if (!allowEmpty && !value.trim()) {
      setLocalError("Dit veld is verplicht");
      return;
    }
    onSubmit(value.trim());
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={title} testID={testID}>
      <View style={{ gap: space.xl }}>
        <View style={{ gap: space.xs }}>
          <TextField
            testID={`${testID}-input`}
            label={label}
            placeholder={placeholder}
            value={value}
            onChangeText={(t) => {
              setValue(t);
              setLocalError(null);
            }}
            error={localError ?? error}
            autoFocus
            multiline={multiline}
            maxLength={maxLength}
            style={multiline ? [{ minHeight: 110, textAlignVertical: "top" }, Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null] : undefined}
            returnKeyType={multiline ? "default" : "done"}
            onSubmitEditing={multiline ? undefined : submit}
          />
          <T variant="caption" style={{ textAlign: "right", color: colors.muted }}>
            {value.length}/{maxLength}
          </T>
        </View>
        <Button title="Opslaan" icon="check" onPress={submit} loading={loading} testID={`${testID}-save-button`} />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  icon: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: c.border,
    backgroundColor: c.surfaceTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  iconActive: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
}));
