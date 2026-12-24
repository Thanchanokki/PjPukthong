/**
 * บันทึกรายจ่ายเอง (ไม่มีใบเสร็จ) — แบบย่อของ frontend/src/pages/ManualPage.tsx
 * หนึ่งรายการ = หนึ่งชิ้น ชิ้นนั้นติดหมวดที่เลือก เพราะยอดรายหมวดของหน้าแรก
 * สรุปจากหมวดรายชิ้น ไม่ใช่หมวดของทั้งใบ
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { createTransaction, fetchCategories, today } from "../lib/api";
import { Button, ErrorText, Field, colors, s } from "../lib/ui";

const PAY = [
  { value: "cash", label: "เงินสด" },
  { value: "promptpay", label: "โอน/QR" },
  { value: "card", label: "บัตร" },
] as const;

/** ประเภทร้านตามหมวด — ชุดเดียวกับ MERCHANT_OF_CATEGORY ในเว็บ */
const MERCHANT_OF_CATEGORY: Record<string, string> = {
  food: "restaurant",
  drinks: "restaurant",
  household: "home_hardware",
  personal: "beauty_personal",
  health: "pharmacy",
  transport: "fuel_transport",
  apparel: "department_fashion",
  housing: "bills_services",
};

export default function ManualScreen() {
  const qc = useQueryClient();
  const cats = useQuery({ queryKey: ["categories"], queryFn: fetchCategories });
  const roots = (cats.data ?? []).filter((c) => c.parent_id === null && c.is_active);

  const [shop, setShop] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [category, setCategory] = useState<string | null>(null);
  const [pay, setPay] = useState<string>("cash");

  const value = Number(amount);
  const valid = amount !== "" && Number.isFinite(value) && value > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date);

  const save = useMutation({
    mutationFn: () =>
      createTransaction({
        receipt_id: null,
        merchant_name: shop.trim() || null,
        merchant_type: (category && MERCHANT_OF_CATEGORY[category]) ?? "general_other",
        purchased_at: date,
        total: value.toFixed(2),
        payment_method: pay,
        items: [
          {
            line_no: 1,
            name: shop.trim() || null,
            qty: "1",
            unit_price: value.toFixed(2),
            amount: value.toFixed(2),
            category_id: category,
          },
        ],
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["monthly"] });
      router.back();
    },
  });

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Field
          label="จำนวนเงิน (บาท)"
          value={amount}
          onChangeText={(t) => setAmount(t.replace(/[^0-9.]/g, ""))}
          placeholder="0.00"
          keyboardType="decimal-pad"
          autoFocus
        />
        <Field label="ร้าน / รายการ" value={shop} onChangeText={setShop} placeholder="เช่น ข้าวมันไก่" />
        <Field label="วันที่ (ปี ค.ศ.-เดือน-วัน)" value={date} onChangeText={setDate} placeholder="2026-12-24" />

        <Text style={s.label}>หมวด</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {roots.map((c) => {
            const on = category === c.id;
            return (
              <Pressable key={c.id} onPress={() => setCategory(on ? null : c.id)} style={[s.chip, on && s.chipOn]}>
                <Text style={{ color: on ? colors.paper : colors.ink }}>
                  {c.icon} {c.name}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={s.label}>จ่ายด้วย</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {PAY.map((p) => {
            const on = pay === p.value;
            return (
              <Pressable key={p.value} onPress={() => setPay(p.value)} style={[s.chip, on && s.chipOn]}>
                <Text style={{ color: on ? colors.paper : colors.ink }}>{p.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <ErrorText message={save.error?.message ?? cats.error?.message} />
        <Button title="บันทึก" onPress={() => save.mutate()} loading={save.isPending} disabled={!valid} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
