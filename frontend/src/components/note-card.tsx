import React from "react";
import { Pressable, View } from "react-native";

import { Icon, T } from "@/src/components/ui";
import { makeStyles, radius, space, useTheme } from "@/src/theme";

// Department note ("uitleg") shown above a checklist. Pass onEdit to make it editable.
export function NoteCard({ note, onEdit, testID }: { note: string; onEdit?: () => void; testID?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const body = (
    <>
      <View style={styles.head}>
        <Icon name="sticky-note" size={18} color={colors.brandPrimary} />
        <T variant="label" style={{ flex: 1, color: colors.brandPrimary }}>
          Uitleg
        </T>
        {onEdit ? <Icon name="pencil" size={18} color={colors.brandPrimary} /> : null}
      </View>
      <T testID={testID ? `${testID}-text` : undefined} style={note ? undefined : { color: colors.muted }}>
        {note || "Voeg een korte uitleg toe, bijvoorbeeld werktijden of waar materialen liggen."}
      </T>
    </>
  );
  if (!onEdit) {
    return (
      <View style={styles.card} testID={testID}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={note ? `Uitleg: ${note}. Tik om te bewerken` : "Uitleg toevoegen"}
      onPress={onEdit}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
    >
      {body}
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  card: {
    backgroundColor: c.dept3Tint,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.sm,
    borderWidth: 1,
    borderColor: c.border,
  },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm },
}));
