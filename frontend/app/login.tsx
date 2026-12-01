import Ionicons from "@react-native-vector-icons/ionicons";
import { Redirect } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/src/auth";
import { Button, Field } from "@/src/components/ui";
import { makeStyles, useTheme } from "@/src/theme";

export default function Login() {
  const { admin, signIn } = useAuth();
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (admin) return <Redirect href="/(tabs)/orders" />;

  const submit = async () => {
    setError("");
    if (!email.trim() || !password) return setError("Kullanıcı adı/e-posta ve şifre girin");
    setBusy(true);
    try {
      await signIn(email.trim(), password);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <KeyboardAwareScrollView
        bottomOffset={24}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Animated.View entering={FadeInDown.duration(400)}>
          <View style={styles.logo}><Ionicons name="storefront" size={32} color={colors.onBrandPrimary} /></View>
          <Text style={styles.title}>Tuzla Marina{"\n"}Tobacco Shop</Text>
          <Text style={styles.sub}>Yönetici paneline giriş yapın</Text>
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(120).duration(400)} style={styles.form}>
          <Field label="Kullanıcı Adı veya E-posta" testID="login-email-input" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} autoComplete="username" placeholder="çağandeniz veya ornek@mail.com" />
          <Field label="Şifre" testID="login-password-input" value={password} onChangeText={setPassword} secureTextEntry placeholder="••••••••" onSubmitEditing={submit} />
          {!!error && <Text style={styles.error} testID="login-error">{error}</Text>}
          <Button title="Giriş Yap" onPress={submit} loading={busy} testID="login-submit-button" />
        </Animated.View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: 24, flexGrow: 1 },
  logo: { width: 64, height: 64, borderRadius: 20, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center", marginBottom: 24 },
  title: { fontSize: 32, fontWeight: "800", color: c.onSurface, letterSpacing: -0.5, lineHeight: 38 },
  sub: { fontSize: 16, color: c.muted, marginTop: 8 },
  form: { marginTop: 32 },
  error: { color: c.error, marginBottom: 12, fontSize: 14, fontWeight: "600" },
}));
