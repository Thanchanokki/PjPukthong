/**
 * โครงของทั้งแอป — ทุกไฟล์ใน src/app คือหนึ่งหน้า (expo-router)
 *
 * คุมการเข้าหน้า: ยังไม่ล็อกอิน → เห็นได้แค่หน้า login/register
 * ล็อกอินแล้ว → เข้าหน้า login/register ไม่ได้ เด้งไปหน้าแรก
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { AuthProvider, useAuth } from "../lib/auth";
import { colors } from "../lib/ui";

function Screens() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.paper }}>
        <ActivityIndicator color={colors.stamp} />
      </View>
    );
  }

  const signedIn = Boolean(user);
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.paper },
        headerTintColor: colors.ink,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.paper },
        headerBackTitle: "กลับ",
      }}
    >
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="manual" options={{ title: "บันทึกรายจ่าย" }} />
        <Stack.Screen name="scan" options={{ title: "สแกนใบเสร็จ" }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="register" options={{ title: "สมัครสมาชิก" }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <AuthProvider>
        <StatusBar style="dark" />
        <Screens />
      </AuthProvider>
    </QueryClientProvider>
  );
}
