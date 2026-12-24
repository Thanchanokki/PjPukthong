/**
 * สีและชิ้นส่วนหน้าจอที่ใช้ซ้ำ — สีชุดเดียวกับเว็บ (frontend/tailwind.config.js)
 * ประกาศสีไว้ที่นี่ที่เดียว ห้าม hardcode hex ในไฟล์หน้าจอ
 */
import {
  ActivityIndicator,
  Pressable,
  type PressableProps,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from "react-native";

export const colors = {
  paper: "#F5F1E6", // พื้นหลังหลัก
  ink: "#211D17", // ตัวอักษรหลัก
  stamp: "#BD4A3C", // ปุ่มหลัก, รายจ่าย
  ledger: "#3A6B4C", // สถานะสำเร็จ
  kraft: "#D9CFBB", // เส้นขอบ
  brass: "#D4A13A",
  pine: "#1F5D55", // ปุ่มของ flow สแกนใบเสร็จ
  mist: "#E4F1EC",
  muted: "#6B6459",
  white: "#FFFFFF",
};

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor="#A59E92" style={s.input} {...props} />
    </View>
  );
}

export function Button({
  title,
  loading,
  variant = "primary",
  disabled,
  ...props
}: PressableProps & {
  title: string;
  loading?: boolean;
  variant?: "primary" | "scan" | "ghost";
}) {
  const bg = variant === "primary" ? colors.stamp : variant === "scan" ? colors.pine : "transparent";
  const fg = variant === "ghost" ? colors.stamp : colors.white;
  const off = disabled || loading;
  return (
    <Pressable
      disabled={off}
      style={({ pressed }) => [
        s.button,
        { backgroundColor: bg, opacity: off ? 0.5 : pressed ? 0.85 : 1 },
        variant === "ghost" && { borderWidth: 1, borderColor: colors.kraft },
      ]}
      {...props}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[s.buttonText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function ErrorText({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return <Text style={s.error}>{message}</Text>;
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  content: { padding: 20, gap: 16 },
  title: { fontSize: 24, fontWeight: "700", color: colors.ink },
  subtitle: { fontSize: 15, color: colors.muted },
  label: { fontSize: 14, color: colors.muted },
  input: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.kraft,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.ink,
  },
  button: {
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 50,
  },
  buttonText: { fontSize: 16, fontWeight: "700" },
  error: { color: colors.stamp, fontSize: 14 },
  card: {
    backgroundColor: colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.kraft,
    padding: 16,
    gap: 8,
  },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.kraft,
    backgroundColor: colors.white,
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
});
