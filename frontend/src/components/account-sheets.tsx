import { useMutation } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { View } from "react-native";

import { api, AuthResponse } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Sheet } from "@/src/components/sheet";
import { useToast } from "@/src/components/toast";
import { Button, Icon, T, TextField } from "@/src/components/ui";
import { radius, space, useTheme } from "@/src/theme";

export function ChangePasswordSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { applyAuth } = useAuth();
  const toast = useToast();
  const { colors } = useTheme();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [errors, setErrors] = useState<{ current?: string; next?: string; form?: string }>({});

  useEffect(() => {
    if (visible) {
      setCurrent("");
      setNext("");
      setErrors({});
    }
  }, [visible]);

  const m = useMutation({
    mutationFn: () => api<AuthResponse>("/auth/change-password", { method: "POST", body: { current_password: current, new_password: next } }),
    onSuccess: async (res) => {
      await applyAuth(res);
      toast("Je wachtwoord is gewijzigd");
      onClose();
    },
    onError: (e: Error) => setErrors({ form: e.message }),
  });

  const submit = () => {
    const e: typeof errors = {};
    if (!current) e.current = "Vul je huidige wachtwoord in";
    if (next.length < 6) e.next = "Minimaal 6 tekens";
    setErrors(e);
    if (!Object.keys(e).length) m.mutate();
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Wachtwoord wijzigen" testID="change-password-sheet">
      <View style={{ gap: space.lg }}>
        <TextField
          testID="change-password-current-input"
          label="Huidig wachtwoord"
          icon="lock"
          secureToggle
          value={current}
          onChangeText={setCurrent}
          error={errors.current}
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
        />
        <TextField
          testID="change-password-new-input"
          label="Nieuw wachtwoord"
          placeholder="Minimaal 6 tekens"
          icon="key-round"
          secureToggle
          value={next}
          onChangeText={setNext}
          error={errors.next}
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        {errors.form ? (
          <T testID="change-password-error" accessibilityRole="alert" style={{ color: colors.error }}>
            {errors.form}
          </T>
        ) : null}
        <Button title="Opslaan" icon="check" onPress={submit} loading={m.isPending} testID="change-password-save-button" />
      </View>
    </Sheet>
  );
}

export function DeleteAccountSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { logout, user } = useAuth();
  const router = useRouter();
  const { colors } = useTheme();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const isOwner = user?.role !== "manager";

  useEffect(() => {
    if (visible) {
      setPassword("");
      setError(null);
    }
  }, [visible]);

  const m = useMutation({
    mutationFn: () => api("/account", { method: "DELETE", body: { password } }),
    onSuccess: async () => {
      onClose();
      await logout();
      router.replace("/login");
    },
    onError: (e: Error) => setError(e.message),
  });

  return (
    <Sheet visible={visible} onClose={onClose} title={isOwner ? "Account verwijderen" : "Mijn login verwijderen"} testID="delete-account-sheet">
      <View style={{ gap: space.lg }}>
        <View style={{ flexDirection: "row", gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surfaceTertiary }}>
          <Icon name="shield-alert" size={22} color={colors.error} />
          <T style={{ flex: 1 }} testID="delete-account-message">
            {isOwner
              ? `Dit verwijdert ${user?.company_name ? `“${user.company_name}”` : "je bedrijf"} definitief, met alle medewerkers, afdelingen, taken, aftekeningen, leidinggevenden, logo en achtergrondfoto. Dit kan niet ongedaan worden gemaakt.`
              : `Dit verwijdert alleen jouw login bij ${user?.company_name ? `“${user.company_name}”` : "deze zaak"}. De zaak, het personeel en alle aftekeningen blijven bewaard.`}
          </T>
        </View>
        <TextField
          testID="delete-account-password-input"
          label="Bevestig met je wachtwoord"
          icon="lock"
          secureToggle
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            setError(null);
          }}
          error={error}
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
        />
        <Button
          title={isOwner ? "Account definitief verwijderen" : "Mijn login verwijderen"}
          icon="user-x"
          onPress={() => (password ? m.mutate() : setError("Vul je wachtwoord in"))}
          loading={m.isPending}
          style={{ backgroundColor: colors.error }}
          testID="delete-account-confirm-button"
        />
        <Button title="Annuleren" variant="ghost" onPress={onClose} testID="delete-account-cancel-button" />
      </View>
    </Sheet>
  );
}
