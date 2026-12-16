import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
import "dayjs/locale/nl";
import { useEffect, useState } from "react";
import { Platform, Pressable, Switch, View } from "react-native";

import { Sheet } from "@/src/components/sheet";
import { Button, Icon, T, TextField } from "@/src/components/ui";
import { makeStyles, radius, space, useTheme } from "@/src/theme";

dayjs.extend(customParseFormat);

export type CertificateValues = { name: string; date: Date; managerName: string; watermark: boolean };

export function CertificateSheet({
  visible,
  onClose,
  initialName,
  initialDate,
  loading,
  hasLogo,
  onAddLogo,
  onSubmit,
}: {
  visible: boolean;
  onClose: () => void;
  initialName: string;
  initialDate: Date;
  loading?: boolean;
  hasLogo: boolean;
  onAddLogo: () => void;
  onSubmit: (v: CertificateValues) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [name, setName] = useState(initialName);
  const [date, setDate] = useState(initialDate);
  const [dateText, setDateText] = useState("");
  const [manager, setManager] = useState("");
  const [watermark, setWatermark] = useState(hasLogo);
  const [showIosPicker, setShowIosPicker] = useState(false);
  const [error, setError] = useState<{ name?: string; date?: string }>({});

  useEffect(() => {
    if (visible) {
      setName(initialName);
      setDate(initialDate);
      setDateText(dayjs(initialDate).format("DD-MM-YYYY"));
      setManager("");
      setWatermark(hasLogo);
      setShowIosPicker(false);
      setError({});
    }
  }, [visible, initialName, initialDate, hasLogo]);

  const openPicker = () => {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({ value: date, mode: "date", maximumDate: new Date(), onChange: (e, d) => e.type === "set" && d && setDate(d) });
    } else {
      setShowIosPicker((s) => !s);
    }
  };

  const submit = () => {
    let d = date;
    if (Platform.OS === "web") {
      const parsed = dayjs(dateText.trim(), ["DD-MM-YYYY", "D-M-YYYY"], true);
      if (!parsed.isValid()) {
        setError({ date: "Gebruik het formaat DD-MM-JJJJ" });
        return;
      }
      d = parsed.toDate();
    }
    if (!name.trim()) {
      setError({ name: "Naam is verplicht" });
      return;
    }
    onSubmit({ name: name.trim(), date: d, managerName: manager.trim(), watermark: hasLogo && watermark });
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Certificaat maken" testID="certificate-sheet">
      <View style={{ gap: space.lg }}>
        <T style={{ color: colors.muted }}>Deze gegevens gelden alleen voor het certificaat.</T>
        <TextField
          testID="certificate-name-input"
          label="Naam"
          value={name}
          onChangeText={(t) => {
            setName(t);
            setError({});
          }}
          maxLength={80}
          error={error.name}
          returnKeyType="next"
        />
        {Platform.OS === "web" ? (
          <TextField
            testID="certificate-date-input"
            label="Datum"
            placeholder="DD-MM-JJJJ"
            value={dateText}
            onChangeText={(t) => {
              setDateText(t);
              setError({});
            }}
            maxLength={10}
            error={error.date}
          />
        ) : (
          <View style={{ gap: space.xs }}>
            <T variant="label">Datum</T>
            <Pressable
              testID="certificate-date-button"
              accessibilityRole="button"
              accessibilityLabel={`Datum: ${dayjs(date).locale("nl").format("D MMMM YYYY")}. Tik om te wijzigen`}
              onPress={openPicker}
              style={({ pressed }) => [styles.dateRow, pressed && { opacity: 0.7 }]}
            >
              <Icon name="calendar" size={20} color={colors.muted} />
              <T variant="bodyStrong" style={{ flex: 1 }}>
                {dayjs(date).locale("nl").format("D MMMM YYYY")}
              </T>
              <Icon name="chevron-down" size={20} color={colors.muted} />
            </Pressable>
            {Platform.OS === "ios" && showIosPicker ? (
              <DateTimePicker
                testID="certificate-date-picker"
                value={date}
                mode="date"
                display="inline"
                locale="nl-NL"
                maximumDate={new Date()}
                accentColor={colors.brandPrimary}
                onChange={(_, d) => d && setDate(d)}
              />
            ) : null}
          </View>
        )}
        <TextField
          testID="certificate-manager-input"
          label="Naam leidinggevende (optioneel)"
          placeholder="Bijv. Sanne de Vries"
          value={manager}
          onChangeText={setManager}
          maxLength={80}
          returnKeyType="done"
          onSubmitEditing={submit}
        />
        <View style={styles.switchRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <T variant="bodyStrong" style={!hasLogo && { color: colors.muted }}>
              Bedrijfslogo licht op de achtergrond
            </T>
            <T variant="caption" testID="certificate-watermark-hint">
              {!hasLogo
                ? "Nog geen logo geüpload. Het certificaat krijgt een standaard watermerk."
                : watermark
                  ? "Je logo staat vaag op de achtergrond."
                  : "Uit: het certificaat krijgt een standaard watermerk."}
            </T>
          </View>
          <Switch
            testID="certificate-watermark-switch"
            accessibilityLabel="Bedrijfslogo licht op de achtergrond"
            value={hasLogo && watermark}
            disabled={!hasLogo}
            onValueChange={setWatermark}
            trackColor={{ false: colors.borderStrong, true: colors.brandPrimary }}
            thumbColor={colors.surfaceSecondary}
            // react-native-web uses its own teal thumb color unless activeThumbColor is set.
            {...({ activeThumbColor: colors.surfaceSecondary } as object)}
            ios_backgroundColor={colors.borderStrong}
          />
        </View>
        {!hasLogo ? (
          <Button title="Logo toevoegen" icon="image-plus" variant="secondary" onPress={onAddLogo} testID="certificate-add-logo-button" />
        ) : null}
        <Button title="Certificaat maken" icon="award" onPress={submit} loading={loading} testID="certificate-create-button" />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  switchRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 48 },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: 52,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: c.border,
    backgroundColor: c.surfaceTertiary,
  },
}));
