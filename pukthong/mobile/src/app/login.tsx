import { Link } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../lib/auth";
import { Button, ErrorText, Field, colors, s } from "../lib/ui";

export default function LoginScreen() {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      // สำเร็จแล้ว _layout.tsx พาไปหน้าแรกเอง
      await login(email.trim(), password);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={[s.content, { flexGrow: 1, justifyContent: "center" }]}>
          <View style={{ alignItems: "center", gap: 6, marginBottom: 12 }}>
            <Text style={{ fontSize: 34, fontWeight: "800", color: colors.stamp }}>PUKTHONG</Text>
            <Text style={s.subtitle}>สแกนใบเสร็จ บันทึกรายจ่าย ง่ายในไม่กี่วินาที</Text>
          </View>

          <Field
            label="อีเมล"
            value={email}
            onChangeText={setEmail}
            placeholder="yourname@example.com"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
          />
          <Field
            label="รหัสผ่าน"
            value={password}
            onChangeText={setPassword}
            placeholder="••••••••"
            secureTextEntry
            autoComplete="password"
            onSubmitEditing={submit}
          />
          <ErrorText message={error} />
          <Button title="เข้าสู่ระบบ" onPress={submit} loading={busy} disabled={!email || !password} />

          <View style={{ flexDirection: "row", justifyContent: "center", gap: 6 }}>
            <Text style={s.subtitle}>ยังไม่มีบัญชี?</Text>
            <Link href="/register" style={{ color: colors.stamp, fontWeight: "700", fontSize: 15 }}>
              สมัครสมาชิก
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
