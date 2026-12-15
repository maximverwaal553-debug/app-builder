import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { Department } from "@/src/api";
import { DeptIcon, Icon, T } from "@/src/components/ui";
import { makeStyles, radius, space, useTheme } from "@/src/theme";

// Vertical radio list of departments (used in add-staff and change-department sheets).
export function DepartmentPicker({
  departments,
  value,
  onChange,
  testIDPrefix,
}: {
  departments: Department[];
  value?: string;
  onChange: (id: string) => void;
  testIDPrefix: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <ScrollView style={{ maxHeight: 280 }} contentContainerStyle={{ gap: space.sm }} accessibilityRole="radiogroup" nestedScrollEnabled>
      {departments.map((d) => {
        const active = d.id === value;
        return (
          <Pressable
            key={d.id}
            testID={`${testIDPrefix}-${d.id}`}
            accessibilityRole="radio"
            accessibilityState={{ selected: active, checked: active }}
            accessibilityLabel={`Afdeling ${d.name}`}
            onPress={() => onChange(d.id)}
            style={[styles.option, active && styles.optionActive]}
          >
            <DeptIcon department={d} size={36} />
            <T variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
              {d.name}
            </T>
            <View style={[styles.radio, active && styles.radioActive]}>
              {active ? <Icon name="check" size={16} color={colors.onBrandPrimary} /> : null}
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  option: {
    minHeight: 56,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: c.border,
    backgroundColor: c.surfaceSecondary,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  optionActive: { borderColor: c.brandPrimary, backgroundColor: c.brandTertiary },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: c.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  radioActive: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
}));
