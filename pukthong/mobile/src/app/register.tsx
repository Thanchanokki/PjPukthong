import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView } from "react-native";

import { useAuth } from "../lib/auth";
import { Button, ErrorText, Field, s } from "../lib/ui";

/** สมัครขั้นตอนเดียว อีเมลโดเมนไหนก็ได้ ไม่มี OTP (ตรงกับ backend ตอนนี้) */
export default function RegisterScreen() {
  const { register } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (password.length < 8) return setError("รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร");
    if (password !== confirm) return setError("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
    setBusy(true);
    setError(null);
    try {
      await register(name.trim(), email.trim(), password);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Field label="ชื่อ" value={name} onChangeText={setName} placeholder="ชื่อที่ให้แอปเรียก" />
        <Field
          label="อีเมล"
          value={email}
          onChangeText={setEmail}
          placeholder="yourname@example.com"
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
        />
        <Field
          label="รหัสผ่าน (อย่างน้อย 8 ตัว)"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="new-password"
        />
        <Field label="ยืนยันรหัสผ่าน" value={confirm} onChangeText={setConfirm} secureTextEntry />
        <ErrorText message={error} />
        <Button
          title="สมัครสมาชิก"
          onPress={submit}
          loading={busy}
          disabled={!name.trim() || !email.trim() || !password || !confirm}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
