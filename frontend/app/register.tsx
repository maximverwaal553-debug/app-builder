import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { useAuth } from "@/src/auth";
import { openPrivacy } from "@/src/links";
import { AuthShell } from "@/src/components/auth-form";
import { Button, T, TextField } from "@/src/components/ui";
import { fonts, makeStyles, radius, space, useTheme } from "@/src/theme";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
type Mode = "owner" | "manager";
type Errors = { company?: string; name?: string; email?: string; password?: string; code?: string; form?: string };

export default function Register() {
  const { register, join, user } = useAuth();
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const [mode, setMode] = useState<Mode>("owner");
  const [company, setCompany] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);

  if (user) return <Redirect href="/(tabs)" />;

  const submit = async () => {
    const e: Errors = {};
    if (mode === "owner" && !company.trim()) e.company = "Vul de naam van je bedrijf in";
    if (!name.trim()) e.name = "Vul je naam in";
    if (!EMAIL_RE.test(email.trim())) e.email = "Vul een geldig e-mailadres in";
    if (password.length < 6) e.password = "Minimaal 6 tekens";
    if (mode === "manager" && code.replace(/[^a-z0-9]/gi, "").length !== 8) e.code = "De code bestaat uit 8 tekens";
    setErrors(e);
    if (Object.keys(e).length) return;
    setLoading(true);
    try {
      if (mode === "owner") await register(company.trim(), email.trim(), password, name.trim());
      else await join({ name: name.trim(), email: email.trim(), password, code: code.trim() });
      router.replace(mode === "owner" ? { pathname: "/(tabs)", params: { welkom: "1" } } : "/(tabs)");
    } catch (err: any) {
      setErrors(mode === "manager" && err.status === 400 && /code/i.test(err.message) ? { code: err.message } : { form: err.message });
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    setErrors({});
  };

  return (
    <AuthShell
      testID="register-screen"
      title="Account aanmaken"
      subtitle={mode === "owner" ? "Start met een standaard checklijst voor keuken en bediening." : "Sluit je aan bij je zaak met de code van de eigenaar."}
      footerText="Heb je al een account?"
      footerAction="Inloggen"
      onFooterPress={() => router.replace("/login")}
    >
      <View style={styles.segment} accessibilityRole="radiogroup">
        {(
          [
            ["owner", "Nieuw bedrijf"],
            ["manager", "Ik heb een code"],
          ] as const
        ).map(([m, label]) => (
          <Pressable
            key={m}
            testID={`register-mode-${m}`}
            accessibilityRole="radio"
            accessibilityState={{ selected: mode === m }}
            onPress={() => switchMode(m)}
            style={[styles.segBtn, mode === m && styles.segBtnActive]}
          >
            <T style={[styles.segText, mode === m && { color: colors.onBrandPrimary }]}>{label}</T>
          </Pressable>
        ))}
      </View>
      {mode === "manager" ? (
        <T style={{ color: colors.muted }} testID="register-manager-hint">
          Ik ben leidinggevende en heb een uitnodigingscode. Je ziet daarna alleen de gegevens van die zaak.
        </T>
      ) : (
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
      )}
      <TextField
        testID="register-name-input"
        label="Je naam"
        placeholder="Bijv. Sanne de Vries"
        icon="user"
        value={name}
        onChangeText={setName}
        error={errors.name}
        autoCapitalize="words"
        autoComplete="name"
        returnKeyType="next"
        maxLength={80}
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
        returnKeyType={mode === "manager" ? "next" : "go"}
        onSubmitEditing={mode === "manager" ? undefined : submit}
      />
      {mode === "manager" ? (
        <TextField
          testID="register-code-input"
          label="Uitnodigingscode"
          placeholder="Bijv. 4WKD766U"
          icon="key-round"
          value={code}
          onChangeText={(t) => setCode(t.toUpperCase())}
          error={errors.code}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={12}
          returnKeyType="go"
          onSubmitEditing={submit}
        />
      ) : null}
      {errors.form ? (
        <T testID="register-form-error" accessibilityRole="alert" style={{ color: colors.error }}>
          {errors.form}
        </T>
      ) : null}
      <Button
        title={mode === "owner" ? "Account aanmaken" : "Aansluiten bij zaak"}
        onPress={submit}
        loading={loading}
        testID="register-submit-button"
      />
      <T variant="caption" style={{ textAlign: "center" }}>
        Door een account aan te maken ga je akkoord met ons{" "}
        <T variant="caption" style={{ color: colors.brandPrimary, textDecorationLine: "underline" }} onPress={openPrivacy} testID="register-privacy-link" accessibilityRole="link">
          privacybeleid
        </T>
        .
      </T>
    </AuthShell>
  );
}

const useStyles = makeStyles((c) => ({
  segment: { flexDirection: "row", gap: space.sm, padding: 4, borderRadius: radius.md, backgroundColor: c.surfaceTertiary },
  segBtn: { flex: 1, minHeight: 44, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", paddingHorizontal: space.sm },
  segBtnActive: { backgroundColor: c.brandPrimary },
  segText: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurfaceTertiary },
}));
