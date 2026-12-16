import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
import "dayjs/locale/nl";
import { useEffect, useState } from "react";
import { Platform, Pressable, Switch, View } from "react-native";

import { openCertificateWindow, shareCertificateFile, shareCertificateWhatsApp } from "@/src/certificate";
import { Sheet } from "@/src/components/sheet";
import { useToast } from "@/src/components/toast";
import { Button, Icon, T, TextField } from "@/src/components/ui";
import { makeStyles, radius, space, useTheme } from "@/src/theme";

dayjs.extend(customParseFormat);

export type CertificateValues = { name: string; date: Date; managerName: string; watermark: boolean };

export function CertificateSheet({
  visible,
  onClose,
  initialName,
  initialDate,
  initialManager,
  loading,
  hasLogo,
  canAddLogo,
  onAddLogo,
  onSubmit,
}: {
  visible: boolean;
  onClose: () => void;
  initialName: string;
  initialDate: Date;
  initialManager: string;
  loading?: boolean;
  hasLogo: boolean;
  canAddLogo: boolean;
  onAddLogo: () => void;
  /** Returns the PDF file uri on native (then the share step is shown), or null on web (print dialog). */
  onSubmit: (v: CertificateValues, webWindow: Window | null) => Promise<string | null>;
}) {
  const toast = useToast();
  const [pdf, setPdf] = useState<{ uri: string; name: string } | null>(null);
  const [sharing, setSharing] = useState<"whatsapp" | "other" | null>(null);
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
      setManager(initialManager);
      setWatermark(hasLogo);
      setPdf(null);
      setShowIosPicker(false);
      setError({});
    }
  }, [visible, initialName, initialDate, initialManager, hasLogo]);

  const openPicker = () => {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({ value: date, mode: "date", maximumDate: new Date(), onChange: (e, d) => { if (e.type === "set" && d) { setDate(d); setError((x) => ({ ...x, date: undefined })); } } });
    } else {
      setShowIosPicker((s) => !s);
    }
  };

  const submit = async () => {
    let d = date;
    const e: { name?: string; date?: string } = {};
    if (Platform.OS === "web") {
      const parsed = dayjs(dateText.trim(), ["DD-MM-YYYY", "D-M-YYYY"], true);
      if (!parsed.isValid()) e.date = "Gebruik het formaat DD-MM-JJJJ";
      else d = parsed.toDate();
    }
    if (!e.date && dayjs(d).isAfter(dayjs(), "day")) e.date = "De datum kan niet in de toekomst liggen";
    if (!name.trim()) e.name = "Naam is verplicht";
    setError(e);
    if (e.name || e.date) return;
    const webWindow = openCertificateWindow();
    const uri = await onSubmit({ name: name.trim(), date: d, managerName: manager.trim(), watermark: hasLogo && watermark }, webWindow);
    if (uri) setPdf({ uri, name: name.trim() });
  };

  const share = async (kind: "whatsapp" | "other") => {
    if (!pdf) return;
    setSharing(kind);
    try {
      if (kind === "whatsapp") await shareCertificateWhatsApp(pdf.uri, pdf.name, (m) => toast(m));
      else await shareCertificateFile(pdf.uri, pdf.name);
    } catch {
      toast("Delen is niet gelukt. Probeer het opnieuw.", "error");
    } finally {
      setSharing(null);
    }
  };

  if (pdf) {
    return (
      <Sheet visible={visible} onClose={onClose} title="Certificaat is klaar" testID="certificate-ready-sheet">
        <View style={{ gap: space.lg }}>
          <View style={styles.ready}>
            <Icon name="award" size={28} color={colors.brandPrimary} />
            <T style={{ flex: 1 }}>Het certificaat voor {pdf.name} staat klaar als PDF.</T>
          </View>
          <Button
            title="Delen via WhatsApp"
            icon="message-circle"
            onPress={() => share("whatsapp")}
            loading={sharing === "whatsapp"}
            testID="certificate-share-whatsapp-button"
          />
          <Button
            title="Delen of opslaan"
            icon="share-2"
            variant="secondary"
            onPress={() => share("other")}
            loading={sharing === "other"}
            testID="certificate-share-other-button"
          />
          <Button title="Klaar" variant="ghost" onPress={onClose} testID="certificate-ready-close-button" />
        </View>
      </Sheet>
    );
  }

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
            setError((x) => ({ ...x, name: undefined }));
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
              setError((x) => ({ ...x, date: undefined }));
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
        {!hasLogo && canAddLogo ? (
          <Button title="Logo toevoegen" icon="image-plus" variant="secondary" onPress={onAddLogo} testID="certificate-add-logo-button" />
        ) : null}
        {!hasLogo && !canAddLogo ? (
          <T variant="caption" testID="certificate-logo-owner-only">
            Alleen de eigenaar kan een logo toevoegen in Instellingen.
          </T>
        ) : null}
        <Button title="Certificaat maken" icon="award" onPress={submit} loading={loading} testID="certificate-create-button" />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  ready: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: c.brandTertiary },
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
