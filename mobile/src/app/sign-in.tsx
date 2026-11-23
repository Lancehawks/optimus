import { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { useAuth } from "@/auth/AuthProvider";
import { Button, Screen, TextField } from "@/components/ui";
import { API_URL } from "@/lib/config";
import { spacing, useTheme } from "@/lib/theme";

export default function SignIn() {
  const { signIn } = useAuth();
  const theme = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <View style={styles.header}>
          <Text style={[styles.brand, { color: theme.heading }]}>Optimus</Text>
          <Text style={[styles.subtitle, { color: theme.muted }]}>Sign in to your Lancehawks workspace.</Text>
        </View>
        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
        />
        <TextField
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="password"
          textContentType="password"
          onSubmitEditing={submit}
        />
        {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
        <Button label="Sign in" onPress={submit} loading={busy} />
        <Button
          label="Forgot password?"
          variant="secondary"
          onPress={() => WebBrowser.openBrowserAsync(`${API_URL}/forgot-password`)}
        />
        <Text style={[styles.note, { color: theme.muted }]}>
          Optimus is invite-only. Accept your invitation link on the web first, then sign in here.
        </Text>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { marginTop: spacing.xxl * 2, marginBottom: spacing.xl, gap: spacing.xs },
  brand: { fontSize: 34, fontWeight: "600" },
  subtitle: { fontSize: 15 },
  error: { fontSize: 14 },
  note: { fontSize: 12, textAlign: "center", marginTop: spacing.md, lineHeight: 18 },
});
