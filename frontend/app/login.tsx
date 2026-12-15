import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable } from "react-native";

import { useAuth } from "@/src/auth";
import { AuthShell } from "@/src/components/auth-form";
import { Button, T, TextField } from "@/src/components/ui";
import { fonts, useTheme } from "@/src/theme";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Login() {
  const { login, user } = useAuth();
  const router = useRouter();
  const { colors } = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [loading, setLoading] = useState(false);

  if (user) return <Redirect href="/(tabs)" />;

  const submit = async () => {
    const e: typeof errors = {};
    if (!EMAIL_RE.test(email.trim())) e.email = "Vul een geldig e-mailadres in";
    if (!password) e.password = "Vul je wachtwoord in";
    setErrors(e);
    if (Object.keys(e).length) return;
    setLoading(true);
    try {
      await login(email.trim(), password);
      router.replace("/(tabs)");
    } catch (err: any) {
      setErrors({ form: err.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      testID="login-screen"
      title="Inloggen"
      subtitle="Log in als manager om de voortgang van je team te bekijken."
      footerText="Nog geen account?"
      footerAction="Registreren"
      onFooterPress={() => router.replace("/register")}
    >
      <TextField
        testID="login-email-input"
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
        testID="login-password-input"
        label="Wachtwoord"
        placeholder="Je wachtwoord"
        icon="lock"
        secureToggle
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        autoCapitalize="none"
        autoComplete="password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      {errors.form ? (
        <T testID="login-form-error" accessibilityRole="alert" style={{ color: colors.error }}>
          {errors.form}
        </T>
      ) : null}
      <Button title="Inloggen" onPress={submit} loading={loading} testID="login-submit-button" />
      <Pressable
        testID="login-forgot-password-link"
        accessibilityRole="link"
        accessibilityLabel="Wachtwoord vergeten?"
        onPress={() => router.push({ pathname: "/forgot-password", params: email.trim() ? { email: email.trim() } : {} })}
        style={{ minHeight: 44, alignSelf: "center", justifyContent: "center", paddingHorizontal: 8 }}
      >
        <T style={{ color: colors.brandPrimary, fontFamily: fonts.semibold }}>Wachtwoord vergeten?</T>
      </Pressable>
    </AuthShell>
  );
}
