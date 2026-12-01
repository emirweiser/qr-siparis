import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ActivityIndicator, Switch, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Settings as S } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useToast } from "@/src/components/toast";
import { Button, Field, haptic } from "@/src/components/ui";
import { usesNativeTabs } from "@/src/navigation";
import { makeStyles, useTheme } from "@/src/theme";

export default function Settings() {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  const { admin, signOut } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api<S>("/admin/settings") });
  const [f, setF] = useState<S | null>(null);
  const [minOrder, setMinOrder] = useState("");
  const [fee, setFee] = useState("");
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);

  const sendReport = async () => {
    setSending(true);
    try {
      const r = await api<{ count: number; to: string }>("/admin/report/send", { method: "POST" });
      haptic("success");
      toast(`Rapor gönderildi (${r.count} sipariş) → ${r.to}`);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    if (q.data) {
      setF(q.data);
      setMinOrder(String(q.data.min_order));
      setFee(String(q.data.delivery_fee));
    }
  }, [q.data]);

  const save = async (override?: Partial<S>) => {
    if (!f) return;
    setSaving(true);
    try {
      const body = { ...f, ...override, min_order: parseFloat(minOrder.replace(",", ".")) || 0, delivery_fee: parseFloat(fee.replace(",", ".")) || 0 };
      const r = await api<S>("/admin/settings", { method: "PUT", body });
      qc.setQueryData(["settings"], r);
      haptic("success");
      toast("Ayarlar kaydedildi");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  if (!f) {
    return <View style={[styles.root, { alignItems: "center", justifyContent: "center" }]}><ActivityIndicator color={colors.brandPrimary} /></View>;
  }

  return (
    <View style={styles.root}>
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: bottomChrome + 24 }}>
        <Text style={styles.h1}>Ayarlar</Text>

        <View style={[styles.openCard, !f.is_open && styles.closedCard]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.openTitle}>{f.is_open ? "Dükkan Açık" : "Dükkan Kapalı"}</Text>
            <Text style={styles.openSub}>{f.is_open ? "Müşteriler sipariş verebilir" : "Sipariş alınmıyor"}</Text>
          </View>
          <Switch
            testID="shop-open-switch"
            value={f.is_open}
            onValueChange={(v) => { setF({ ...f, is_open: v }); save({ is_open: v }); }}
            trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
            thumbColor={colors.surface}
          />
        </View>

        <Text style={styles.section}>DÜKKAN</Text>
        <View style={styles.card}>
          <Field label="Dükkan Adı" testID="settings-shop-name-input" value={f.shop_name} onChangeText={(t) => setF({ ...f, shop_name: t })} />
          <Field label="Duyuru (menüde görünür)" testID="settings-announcement-input" value={f.announcement} onChangeText={(t) => setF({ ...f, announcement: t })} placeholder="Örn: Marina içine 20 dk'da teslim" />
          <Field label="WhatsApp Numarası" testID="settings-whatsapp-input" value={f.whatsapp} onChangeText={(t) => setF({ ...f, whatsapp: t })} placeholder="905xxxxxxxxx" keyboardType="phone-pad" />
          <Text style={styles.hint}>Ülke koduyla girin (örn: 905321234567). Boş bırakılırsa WhatsApp butonu görünmez.</Text>
        </View>

        <Text style={styles.section}>SİPARİŞ</Text>
        <View style={styles.card}>
          <Field label="Minimum Sipariş Tutarı (₺)" testID="settings-min-order-input" value={minOrder} onChangeText={setMinOrder} keyboardType="decimal-pad" />
          <Field label="Teslimat Ücreti (₺)" testID="settings-delivery-fee-input" value={fee} onChangeText={setFee} keyboardType="decimal-pad" />
        </View>

        <Text style={styles.section}>BİLDİRİMLER</Text>
        <View style={styles.card}>
          <Field label="Sipariş Bildirim E-postası" testID="settings-email-input" value={f.notification_email} onChangeText={(t) => setF({ ...f, notification_email: t })} autoCapitalize="none" keyboardType="email-address" />
          <Text style={styles.hint}>Her yeni siparişte bu adrese e-posta, telefonunuza özel sesli bildirim gelir.</Text>
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.switchTitle}>Günlük Rapor Maili</Text>
              <Text style={styles.switchSub}>Her gece 23:45&apos;te sipariş sayısı, ciro ve en çok satanlar</Text>
            </View>
            <Switch
              testID="daily-report-switch"
              value={f.daily_report ?? true}
              onValueChange={(v) => { setF({ ...f, daily_report: v }); save({ daily_report: v }); }}
              trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
              thumbColor={colors.surface}
            />
          </View>
          <Button title="Bugünün Raporunu Şimdi Gönder" icon="mail-outline" variant="secondary" onPress={sendReport} loading={sending} testID="send-report-now-button" style={{ marginBottom: 12 }} />
        </View>

        <Button title="Kaydet" onPress={() => save()} loading={saving} testID="settings-save-button" style={{ marginTop: 16 }} />

        <Text style={styles.account} testID="settings-admin-email">Giriş: {admin?.email}</Text>
        <Button title="Çıkış Yap" variant="danger" icon="log-out-outline" onPress={signOut} testID="logout-button" />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surfaceSecondary },
  h1: { fontSize: 32, fontWeight: "800", color: c.onSurface, letterSpacing: -0.5, marginBottom: 16 },
  openCard: { flexDirection: "row", alignItems: "center", backgroundColor: c.brandTertiary, borderRadius: 20, padding: 16 },
  closedCard: { backgroundColor: c.surfaceTertiary },
  openTitle: { fontSize: 18, fontWeight: "800", color: c.onSurface },
  openSub: { fontSize: 13, color: c.onSurfaceSecondary, marginTop: 2 },
  section: { fontSize: 13, fontWeight: "700", color: c.muted, marginTop: 24, marginBottom: 8, letterSpacing: 0.5 },
  card: { backgroundColor: c.surface, borderRadius: 12, padding: 16, paddingBottom: 4, borderWidth: 1, borderColor: c.border },
  hint: { fontSize: 12, color: c.muted, marginTop: -8, marginBottom: 12 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: c.divider, marginBottom: 8 },
  switchTitle: { fontSize: 15, fontWeight: "700", color: c.onSurface },
  switchSub: { fontSize: 12, color: c.muted, marginTop: 2 },
  account: { fontSize: 13, color: c.muted, textAlign: "center", marginTop: 32, marginBottom: 8 },
}));
