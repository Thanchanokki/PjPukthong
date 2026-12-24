/**
 * สแกนใบเสร็จ: ถ่ายรูป (หรือเลือกจากคลัง) → อัปโหลด → ให้ AI อ่าน → ตรวจ → บันทึก
 *
 * แบบย่อของ ScanPage + ReviewPage ในเว็บ: แสดงผลที่ AI อ่านให้ดู แล้วบันทึกตามนั้น
 * ยังแก้ข้อมูลรายช่องไม่ได้ — ถ้าอ่านผิดให้กดยกเลิกแล้วไปบันทึกเองแทน
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Image, ScrollView, Text, View } from "react-native";

import {
  type ExtractResult,
  baht,
  createTransaction,
  extractReceipt,
  today,
  uploadReceipt,
} from "../lib/api";
import { Button, ErrorText, colors, s } from "../lib/ui";

type Step =
  | { kind: "pick" }
  | { kind: "working"; uri: string; label: string }
  | { kind: "review"; uri: string; result: ExtractResult }
  | { kind: "blocked"; uri: string | null; title: string; message: string };

export default function ScanScreen() {
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>({ kind: "pick" });
  const [error, setError] = useState<string | null>(null);

  async function start(source: "camera" | "library") {
    setError(null);
    const perm =
      source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError(
        source === "camera"
          ? "แอปยังไม่ได้รับสิทธิ์ใช้กล้อง — เปิดได้ที่ ตั้งค่า → Expo Go → กล้อง"
          : "แอปยังไม่ได้รับสิทธิ์เข้าคลังรูป",
      );
      return;
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.8 };
    const picked =
      source === "camera"
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    if (picked.canceled || !picked.assets[0]) return;

    const asset = picked.assets[0];
    try {
      setStep({ kind: "working", uri: asset.uri, label: "กำลังอัปโหลดรูป…" });
      const up = await uploadReceipt(asset.uri, asset.mimeType ?? "image/jpeg");
      if (up.saved_as) {
        return setStep({
          kind: "blocked",
          uri: asset.uri,
          title: "ใบเสร็จนี้บันทึกไปแล้ว",
          message: `${up.saved_as.merchant_name ?? "ไม่ระบุร้าน"} ฿${baht(up.saved_as.total)} (${up.saved_as.purchased_at})`,
        });
      }
      setStep({ kind: "working", uri: asset.uri, label: "AI กำลังอ่านใบเสร็จ… (อาจใช้เวลาราว 15–30 วินาที)" });
      const result = await extractReceipt(up.receipt_id);
      if (result.unsupported) {
        const { title, message } = result.unsupported;
        return setStep({ kind: "blocked", uri: asset.uri, title, message });
      }
      if (result.duplicate_of) {
        return setStep({
          kind: "blocked",
          uri: asset.uri,
          title: "ใบเสร็จนี้บันทึกไปแล้ว",
          message: result.duplicate_of.reason,
        });
      }
      setStep({ kind: "review", uri: asset.uri, result });
    } catch (e) {
      setError((e as Error).message);
      setStep({ kind: "pick" });
    }
  }

  const save = useMutation({
    mutationFn: (r: ExtractResult) => {
      const d = r.draft;
      if (!d.total) throw new Error("AI อ่านยอดรวมไม่ได้ — กดยกเลิกแล้วไปบันทึกเองแทน");
      return createTransaction({
        receipt_id: r.receipt_id,
        merchant_name: d.merchant_name,
        merchant_type: d.merchant_type,
        branch: d.branch,
        merchant_tax_id: d.merchant_tax_id,
        doc_number: d.doc_number,
        purchased_at: d.issued_at ?? today(),
        purchased_time: d.issued_time,
        subtotal: d.subtotal,
        service_charge: d.service_charge,
        vat_rate: d.vat_rate,
        vat_amount: d.vat_amount,
        total: d.total,
        payment_method: d.payment_method,
        payment_channel: d.payment_channel,
        items: d.line_items
          .filter((it) => (it.name ?? "").trim() !== "" || (it.amount ?? "") !== "")
          .map((it, i) => ({
            line_no: i + 1,
            name: it.name,
            qty: it.qty,
            unit_price: it.unit_price,
            gross_amount: it.gross_amount ?? null,
            discount: it.discount ?? null,
            amount: it.amount,
            flag: it.flag,
            category_id: it.category_id ?? it.category_guess ?? null,
          })),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["monthly"] });
      router.back();
    },
  });

  return (
    <ScrollView contentContainerStyle={s.content}>
      {step.kind === "pick" && (
        <>
          <Text style={s.subtitle}>
            วางใบเสร็จบนพื้นเรียบ ให้เห็นทั้งใบและตัวหนังสือชัด แล้วถ่ายตรงๆ ไม่เอียง
          </Text>
          <Button title="📷 ถ่ายรูปใบเสร็จ" variant="scan" onPress={() => start("camera")} />
          <Button title="🖼️ เลือกจากคลังรูป" variant="ghost" onPress={() => start("library")} />
          <ErrorText message={error} />
        </>
      )}

      {step.kind === "working" && (
        <View style={{ alignItems: "center", gap: 16 }}>
          <Image source={{ uri: step.uri }} style={{ width: 200, height: 280, borderRadius: 12 }} />
          <ActivityIndicator color={colors.pine} size="large" />
          <Text style={[s.subtitle, { textAlign: "center" }]}>{step.label}</Text>
        </View>
      )}

      {step.kind === "blocked" && (
        <>
          <View style={s.card}>
            <Text style={{ fontWeight: "700", fontSize: 17, color: colors.ink }}>{step.title}</Text>
            <Text style={s.subtitle}>{step.message}</Text>
          </View>
          <Button title="สแกนใบอื่น" variant="scan" onPress={() => setStep({ kind: "pick" })} />
        </>
      )}

      {step.kind === "review" && (
        <>
          <View style={s.card}>
            <Text style={{ fontWeight: "700", fontSize: 18, color: colors.ink }}>
              {step.result.draft.merchant_name ?? "ไม่ระบุร้าน"}
            </Text>
            <Text style={s.label}>วันที่ {step.result.draft.issued_at ?? `อ่านไม่ได้ — ใช้วันนี้ (${today()})`}</Text>
            <View style={{ height: 1, backgroundColor: colors.kraft, marginVertical: 4 }} />
            {step.result.draft.line_items.map((it, i) => (
              <View key={i} style={s.row}>
                <Text style={{ flex: 1, color: colors.ink }} numberOfLines={2}>
                  {it.qty && it.qty !== "1" ? `${it.qty} × ` : ""}
                  {it.name ?? "—"}
                </Text>
                <Text style={{ color: colors.ink, fontVariant: ["tabular-nums"] }}>{baht(it.amount)}</Text>
              </View>
            ))}
            <View style={{ height: 1, backgroundColor: colors.kraft, marginVertical: 4 }} />
            <View style={s.row}>
              <Text style={{ fontWeight: "700", color: colors.ink }}>รวม</Text>
              <Text style={{ fontWeight: "800", fontSize: 20, color: colors.stamp }}>
                ฿{baht(step.result.draft.total)}
              </Text>
            </View>
          </View>
          <Text style={s.label}>ตรวจว่ายอดตรงกับใบเสร็จ ถ้าไม่ตรงให้กดยกเลิกแล้วบันทึกเอง</Text>
          <ErrorText message={save.error?.message} />
          <Button title="บันทึก" variant="scan" onPress={() => save.mutate(step.result)} loading={save.isPending} />
          <Button title="ยกเลิก" variant="ghost" onPress={() => setStep({ kind: "pick" })} disabled={save.isPending} />
        </>
      )}
    </ScrollView>
  );
}
