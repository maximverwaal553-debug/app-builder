import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import React, { useState } from "react";
import { Linking, Platform, Pressable, ScrollView, Switch, View } from "react-native";

import { api, ReminderSettings, Settings } from "@/src/api";
import { Sheet } from "@/src/components/sheet";
import { useToast } from "@/src/components/toast";
import { Button, Icon, T } from "@/src/components/ui";
import { deviceTimezone, registerDeviceForPush } from "@/src/push";
import { fonts, makeStyles, radius, space, useTheme } from "@/src/theme";

const WEEKDAYS = [
  { short: "Ma", long: "maandag" },
  { short: "Di", long: "dinsdag" },
  { short: "Wo", long: "woensdag" },
  { short: "Do", long: "donderdag" },
  { short: "Vr", long: "vrijdag" },
  { short: "Za", long: "zaterdag" },
  { short: "Zo", long: "zondag" },
];

function shiftTime(time: string, minutes: number) {
  const [h, m] = time.split(":").map(Number);
  const total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function ReminderCard({ settings }: { settings: Settings }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const r = settings.reminders;
  const [perm, setPerm] = useState<"explain" | "blocked" | null>(null);

  const save = useMutation({
    scope: { id: "reminder-settings" }, // run saves one after another so quick taps are never lost
    mutationFn: (next: ReminderSettings) => api<Settings>("/settings/reminders", { method: "PUT", body: next }),
    onMutate: (next) => {
      const prev = qc.getQueryData<Settings>(["settings"]);
      if (prev) qc.setQueryData(["settings"], { ...prev, reminders: next });
      return { prev };
    },
    onSuccess: (s) => {
      // Only accept the server answer when no newer change is queued.
      if (qc.isMutating({ predicate: (m) => m.options.scope?.id === "reminder-settings" }) <= 1) {
        qc.setQueryData(["settings"], s);
      }
    },
    onError: (e: Error, _n, ctx) => {
      if (ctx?.prev) qc.setQueryData(["settings"], ctx.prev);
      toast(e.message, "error");
    },
  });

  const test = useMutation({
    mutationFn: () => api<{ status: string; message: string }>("/reminders/test", { method: "POST" }),
    onSuccess: (res) => toast(res.message, res.status === "error" ? "error" : "success"),
    onError: (e: Error) => toast(e.message, "error"),
  });

  const update = (patch: Partial<ReminderSettings>) => save.mutate({ ...r, ...patch, timezone: deviceTimezone() });

  const enable = async () => {
    update({ enabled: true });
    await registerDeviceForPush();
  };

  const onToggle = async (value: boolean) => {
    if (!value) return update({ enabled: false });
    if (Platform.OS === "web") return update({ enabled: true });
    const p = await Notifications.getPermissionsAsync();
    if (p.granted) return enable();
    setPerm(p.canAskAgain ? "explain" : "blocked");
  };

  const requestPermission = async () => {
    const p = await Notifications.requestPermissionsAsync();
    if (p.granted) {
      setPerm(null);
      enable();
    } else if (!p.canAskAgain) {
      setPerm("blocked");
    } else {
      setPerm(null);
      toast("Zonder meldingen kunnen we je niet herinneren", "error");
    }
  };

  return (
    <View style={styles.card} testID="reminder-card">
      <View style={styles.headRow}>
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="label" style={styles.cardTitle}>
            Herinneringen
          </T>
          <T variant="caption">Een melding als er nog medewerkers niet volledig zijn opgeleid.</T>
        </View>
        <Switch
          testID="reminder-enabled-switch"
          accessibilityLabel="Herinneringen aan of uit"
          value={r.enabled}
          onValueChange={onToggle}
          trackColor={{ true: colors.brandPrimary, false: colors.borderStrong }}
          thumbColor={colors.surfaceSecondary}
          // react-native-web uses its own teal thumb color unless activeThumbColor is set.
          {...({ activeThumbColor: colors.surfaceSecondary } as object)}
        />
      </View>

      {r.enabled ? (
        <>
          <View style={styles.segment} accessibilityRole="radiogroup">
            {(
              [
                ["daily", "Dagelijks"],
                ["weekly", "Wekelijks"],
              ] as const
            ).map(([key, label]) => {
              const active = r.frequency === key;
              return (
                <Pressable
                  key={key}
                  testID={`reminder-frequency-${key}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active, selected: active }}
                  accessibilityLabel={label}
                  onPress={() => update({ frequency: key })}
                  style={[styles.segBtn, active && styles.segBtnActive]}
                >
                  <T style={[styles.segText, active && { color: colors.onBrandPrimary }]}>{label}</T>
                </Pressable>
              );
            })}
          </View>

          {r.frequency === "weekly" ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow} contentContainerStyle={styles.chipRowContent}>
              {WEEKDAYS.map((d, i) => {
                const active = r.weekday === i;
                return (
                  <Pressable
                    key={d.short}
                    testID={`reminder-weekday-${i}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active, selected: active }}
                    accessibilityLabel={d.long}
                    onPress={() => update({ weekday: i })}
                    hitSlop={{ top: 6, bottom: 6 }}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <T style={[styles.segText, active && { color: colors.onBrandPrimary }]}>{d.short}</T>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          <View style={styles.timeRow}>
            <T variant="bodyStrong" style={{ flex: 1 }}>
              Tijdstip
            </T>
            <Pressable
              testID="reminder-time-earlier"
              accessibilityRole="button"
              accessibilityLabel="30 minuten eerder"
              onPress={() => update({ time: shiftTime(r.time, -30) })}
              style={styles.stepBtn}
            >
              <Icon name="chevron-left" size={22} color={colors.brandPrimary} />
            </Pressable>
            <T style={styles.time} testID="reminder-time-value" accessibilityLabel={`Tijdstip ${r.time}`}>
              {r.time}
            </T>
            <Pressable
              testID="reminder-time-later"
              accessibilityRole="button"
              accessibilityLabel="30 minuten later"
              onPress={() => update({ time: shiftTime(r.time, 30) })}
              style={styles.stepBtn}
            >
              <Icon name="chevron-right" size={22} color={colors.brandPrimary} />
            </Pressable>
          </View>

          <T variant="caption" testID="reminder-summary">
            {r.frequency === "daily" ? `Elke dag om ${r.time}` : `Elke ${WEEKDAYS[r.weekday].long} om ${r.time}`}. Geen melding als iedereen
            volledig is opgeleid. Werkt in de gepubliceerde app, niet in Expo Go.
          </T>
          <Button
            title="Stuur testherinnering"
            icon="mail"
            variant="secondary"
            loading={test.isPending}
            onPress={() => test.mutate()}
            testID="reminder-test-button"
          />
        </>
      ) : null}

      <Sheet visible={perm === "explain"} onClose={() => setPerm(null)} title="Meldingen toestaan" testID="notification-permission-sheet">
        <View style={{ gap: space.lg }}>
          <T>
            We sturen je op het gekozen moment een korte herinnering, bijvoorbeeld “3 medewerkers zijn nog niet volledig opgeleid”. Zo
            vergeet je de inwerklijsten niet.
          </T>
          <Button title="Doorgaan" onPress={requestPermission} testID="notification-permission-continue" />
          <Button title="Niet nu" variant="ghost" onPress={() => setPerm(null)} testID="notification-permission-cancel" />
        </View>
      </Sheet>
      <Sheet visible={perm === "blocked"} onClose={() => setPerm(null)} title="Meldingen staan uit" testID="notification-permission-blocked-sheet">
        <View style={{ gap: space.lg }}>
          <T>Meldingen voor deze app zijn uitgezet. Zet ze aan in de instellingen van je telefoon om herinneringen te ontvangen.</T>
          <Button
            title="Open Instellingen"
            icon="settings"
            onPress={() => {
              setPerm(null);
              Linking.openSettings();
            }}
            testID="notification-permission-open-settings"
          />
          <Button title="Sluiten" variant="ghost" onPress={() => setPerm(null)} testID="notification-permission-blocked-close" />
        </View>
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.surfaceSecondary, borderRadius: radius.lg, padding: space.lg, gap: space.md, borderWidth: 1, borderColor: c.border },
  cardTitle: { color: c.muted, textTransform: "uppercase", letterSpacing: 0.8 },
  headRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  segment: { flexDirection: "row", gap: space.sm },
  segBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: c.border,
    backgroundColor: c.surfaceTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  segBtnActive: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  segText: { fontFamily: fonts.semibold, fontSize: 14, color: c.onSurfaceTertiary },
  chipRow: { height: 56, flexGrow: 0, marginHorizontal: -space.lg },
  chipRowContent: { gap: space.sm, paddingHorizontal: space.lg, alignItems: "center" },
  chip: {
    height: 36,
    minWidth: 44,
    flexShrink: 0,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  chipActive: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  timeRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  stepBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  time: { fontFamily: fonts.bold, fontSize: 20, minWidth: 64, textAlign: "center", color: c.onSurface },
}));
