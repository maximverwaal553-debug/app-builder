import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable } from "react-native";

import { api, AuthResponse } from "@/src/api";
import { useAuth } from "@/src/auth";
import { AuthShell } from "@/src/components/auth-form";
import { useToast } from "@/src/components/toast";
import { Button, T, TextField } from "@/src/components/ui";
import { fonts, useTheme } from "@/src/theme";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPassword() {
  const params = useLocalSearchParams<{ email?: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { applyAuth } = useAuth();
  const toast = useToast();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState(params.email ?? "");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; code?: string; password?: string; form?: string }>({});
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const requestCode = async () => {
    if (!EMAIL_RE.test(email.trim())) {
      setErrors({ email: "Vul een geldig e-mailadres in" });
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      const res = await api<{ message: string }>("/auth/forgot-password", { method: "POST", body: { email: email.trim() } });
      setInfo(res.message);
      setStep("code");
    } catch (e: any) {
      setErrors({ form: e.message });
    } finally {
      setLoading(false);
    }
  };

  const reset = async () => {
    const e: typeof errors = {};
    if (!/^\d{6}$/.test(code.trim())) e.code = "De code bestaat uit 6 cijfers";
    if (password.length < 6) e.password = "Minimaal 6 tekens";
    setErrors(e);
    if (Object.keys(e).length) return;
    setLoading(true);
    try {
      const res = await api<AuthResponse>("/auth/reset-password", {
        method: "POST",
        body: { email: email.trim(), code: code.trim(), new_password: password },
      });
      await applyAuth(res);
      toast("Je wachtwoord is gewijzigd");
      router.replace("/(tabs)");
    } catch (err: any) {
      setErrors({ form: err.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      testID="forgot-password-screen"
      title="Wachtwoord vergeten"
      subtitle={
        step === "email"
          ? "Vul je e-mailadres in. We sturen je een code van 6 cijfers om een nieuw wachtwoord in te stellen."
          : "Vul de code uit de e-mail in en kies een nieuw wachtwoord."
      }
      footerText="Weet je het weer?"
      footerAction="Inloggen"
      onFooterPress={() => router.replace("/login")}
    >
      {step === "email" ? (
        <>
          <TextField
            testID="forgot-email-input"
            label="E-mailadres"
            placeholder="naam@bedrijf.nl"
            icon="mail"
            value={email}
            onChangeText={setEmail}
            error={errors.email}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="send"
            onSubmitEditing={requestCode}
          />
          {errors.form ? (
            <T testID="forgot-form-error" accessibilityRole="alert" style={{ color: colors.error }}>
              {errors.form}
            </T>
          ) : null}
          <Button title="Code versturen" icon="mail" onPress={requestCode} loading={loading} testID="forgot-send-code-button" />
        </>
      ) : (
        <>
          {info ? (
            <T testID="forgot-info-message" accessibilityLiveRegion="polite" style={{ color: colors.success }}>
              {info}
            </T>
          ) : null}
          <TextField
            testID="reset-code-input"
            label="Code uit de e-mail"
            placeholder="123456"
            icon="key-round"
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))}
            error={errors.code}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={6}
          />
          <TextField
            testID="reset-password-input"
            label="Nieuw wachtwoord"
            placeholder="Minimaal 6 tekens"
            icon="lock"
            secureToggle
            value={password}
            onChangeText={setPassword}
            error={errors.password}
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="go"
            onSubmitEditing={reset}
          />
          {errors.form ? (
            <T testID="reset-form-error" accessibilityRole="alert" style={{ color: colors.error }}>
              {errors.form}
            </T>
          ) : null}
          <Button title="Wachtwoord opslaan" icon="check" onPress={reset} loading={loading} testID="reset-submit-button" />
          <Pressable
            testID="reset-resend-link"
            accessibilityRole="button"
            accessibilityLabel="Nieuwe code aanvragen"
            onPress={() => {
              setStep("email");
              setCode("");
              setErrors({});
            }}
            style={{ minHeight: 44, alignSelf: "center", justifyContent: "center", paddingHorizontal: 8 }}
          >
            <T style={{ color: colors.brandPrimary, fontFamily: fonts.semibold }}>Nieuwe code aanvragen</T>
          </Pressable>
        </>
      )}
    </AuthShell>
  );
}
