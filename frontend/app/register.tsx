import { Redirect, useRouter } from "expo-router";
import { useState } from "react";

import { useAuth } from "@/src/auth";
import { AuthShell } from "@/src/components/auth-form";
import { Button, T, TextField } from "@/src/components/ui";
import { useTheme } from "@/src/theme";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Register() {
  const { register, user } = useAuth();
  const router = useRouter();
  const { colors } = useTheme();
  const [company, setCompany] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ company?: string; email?: string; password?: string; form?: string }>({});
  const [loading, setLoading] = useState(false);

  if (user) return <Redirect href="/(tabs)" />;

  const submit = async () => {
    const e: typeof errors = {};
    if (!company.trim()) e.company = "Vul de naam van je bedrijf in";
    if (!EMAIL_RE.test(email.trim())) e.email = "Vul een geldig e-mailadres in";
    if (password.length < 6) e.password = "Minimaal 6 tekens";
    setErrors(e);
    if (Object.keys(e).length) return;
    setLoading(true);
    try {
      await register(company.trim(), email.trim(), password);
      router.replace("/(tabs)");
    } catch (err: any) {
      setErrors({ form: err.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      testID="register-screen"
      title="Account aanmaken"
      subtitle="Start met een standaard checklijst voor keuken en bediening."
      footerText="Heb je al een account?"
      footerAction="Inloggen"
      onFooterPress={() => router.replace("/login")}
    >
      <TextField
        testID="register-company-input"
        label="Bedrijfsnaam"
        placeholder="Bijv. Brasserie De Haven"
        icon="building-2"
        value={company}
        onChangeText={setCompany}
        error={errors.company}
        autoCapitalize="words"
        returnKeyType="next"
        maxLength={100}
      />
      <TextField
        testID="register-email-input"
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
        returnKeyType="next"
      />
      <TextField
        testID="register-password-input"
        label="Wachtwoord"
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
        onSubmitEditing={submit}
      />
      {errors.form ? (
        <T testID="register-form-error" accessibilityRole="alert" style={{ color: colors.error }}>
          {errors.form}
        </T>
      ) : null}
      <Button title="Account aanmaken" onPress={submit} loading={loading} testID="register-submit-button" />
    </AuthShell>
  );
}
