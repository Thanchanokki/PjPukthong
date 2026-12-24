import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { baht, fetchMonthly, thisMonth } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Button, ErrorText, colors, s } from "../lib/ui";

const MONTHS_TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/** '2026-12' → 'ธ.ค. 2569' */
function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS_TH[m - 1]} ${y + 543}`;
}

/** '2026-12-24' → '24 ธ.ค.' */
function dayLabel(date: string) {
  const [, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS_TH[m - 1]}`;
}

export default function HomeScreen() {
  const { user, logout } = useAuth();
  const month = thisMonth();
  const q = useQuery({ queryKey: ["monthly", month], queryFn: () => fetchMonthly(month) });

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      >
        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={s.subtitle}>สวัสดี</Text>
            <Text style={s.title} numberOfLines={1}>
              {user?.name}
            </Text>
          </View>
          <Pressable onPress={logout} hitSlop={10}>
            <Text style={{ color: colors.stamp, fontWeight: "600" }}>ออกจากระบบ</Text>
          </Pressable>
        </View>

        <View style={[s.card, { backgroundColor: colors.ink, borderColor: colors.ink }]}>
          <Text style={{ color: colors.kraft }}>ใช้จ่ายเดือน {monthLabel(month)}</Text>
          {q.isLoading ? (
            <ActivityIndicator color={colors.paper} />
          ) : (
            <Text style={{ color: colors.paper, fontSize: 34, fontWeight: "800" }}>
              ฿{baht(q.data?.expense_total ?? 0)}
            </Text>
          )}
          <Text style={{ color: colors.kraft }}>{q.data?.transaction_count ?? 0} รายการ</Text>
        </View>

        <View style={{ flexDirection: "row", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Button title="📷 สแกนใบเสร็จ" variant="scan" onPress={() => router.push("/scan")} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="✏️ บันทึกเอง" onPress={() => router.push("/manual")} />
          </View>
        </View>

        <ErrorText message={q.error?.message} />

        {q.data && q.data.by_category.length > 0 && (
          <View style={s.card}>
            <Text style={{ fontWeight: "700", color: colors.ink }}>แยกตามหมวด</Text>
            {q.data.by_category.map((c) => (
              <View key={c.category_id} style={s.row}>
                <Text style={{ color: colors.ink, flex: 1 }}>{c.category}</Text>
                <Text style={{ color: colors.ink, fontVariant: ["tabular-nums"] }}>฿{baht(c.total)}</Text>
              </View>
            ))}
          </View>
        )}

        <Text style={{ fontWeight: "700", color: colors.ink, fontSize: 17 }}>รายการล่าสุด</Text>
        {q.data?.transactions.length === 0 && <Text style={s.subtitle}>เดือนนี้ยังไม่มีรายการ ลองสแกนใบเสร็จดูสิ</Text>}
        {q.data?.transactions.slice(0, 20).map((t) => (
          <View key={t.id} style={[s.card, s.row]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.ink, fontWeight: "600" }} numberOfLines={1}>
                {t.merchant_name || "ไม่ระบุร้าน"}
              </Text>
              <Text style={s.label}>
                {dayLabel(t.purchased_at)} · {t.category_root}
              </Text>
            </View>
            <Text style={{ color: colors.stamp, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
              -฿{baht(t.total)}
            </Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
