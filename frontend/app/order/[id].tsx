import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Order, OrderStatus, PAYMENT_LABELS, STATUS_LABELS, tl } from "@/src/api";
import { useToast } from "@/src/components/toast";
import { Button, EmptyState, haptic, StatusBadge } from "@/src/components/ui";
import { makeStyles, useTheme } from "@/src/theme";

const FLOW: OrderStatus[] = ["new", "preparing", "on_the_way", "delivered"];

export default function OrderDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState<OrderStatus | null>(null);

  const q = useQuery({ queryKey: ["order", id], queryFn: () => api<Order>(`/admin/orders/${id}`) });
  const o = q.data;

  const setStatus = async (status: OrderStatus) => {
    setBusy(status);
    try {
      const r = await api<Order>(`/admin/orders/${id}/status`, { method: "PATCH", body: { status } });
      qc.setQueryData(["order", id], r);
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["stats"] });
      haptic("success");
      toast(`Durum: ${STATUS_LABELS[status]}`);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(null);
    }
  };

  const phoneDigits = o?.phone.replace(/\D/g, "") ?? "";
  const waNumber = phoneDigits.startsWith("0") ? `9${phoneDigits}` : phoneDigits;

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/orders"))} style={styles.back} testID="order-back-button">
          <Ionicons name="chevron-back" size={24} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.htitle}>{o ? `Sipariş #${o.order_no}` : "Sipariş"}</Text>
        <View style={{ width: 44 }} />
      </View>
      {q.isLoading ? (
        <ActivityIndicator style={{ marginTop: 48 }} color={colors.brandPrimary} />
      ) : !o ? (
        <EmptyState icon="alert-circle-outline" title="Sipariş bulunamadı" />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24, gap: 12 }}>
          <View style={styles.card}>
            <View style={styles.row}>
              <StatusBadge status={o.status} />
              <Text style={styles.meta}>{new Date(o.created_at).toLocaleString("tr-TR")}</Text>
            </View>
            <Text style={styles.name} testID="order-customer-name">{o.customer_name}</Text>
            <View style={styles.infoRow}><Ionicons name="call-outline" size={18} color={colors.muted} /><Text style={styles.info} testID="order-phone">{o.phone}</Text></View>
            <View style={styles.infoRow}><Ionicons name="location-outline" size={18} color={colors.muted} /><Text style={styles.info} testID="order-address">{o.address}</Text></View>
            <View style={styles.infoRow}><Ionicons name={o.payment_method === "cash" ? "cash-outline" : "card-outline"} size={18} color={colors.muted} /><Text style={[styles.info, { fontWeight: "700" }]} testID="order-payment">{PAYMENT_LABELS[o.payment_method]}</Text></View>
            {!!o.note && (
              <View style={styles.note} testID="order-note">
                <Text style={styles.noteLbl}>Müşteri notu</Text>
                <Text style={styles.noteText}>{o.note}</Text>
              </View>
            )}
            <View style={styles.actions}>
              <Button title="Ara" icon="call" variant="secondary" style={{ flex: 1 }} onPress={() => Linking.openURL(`tel:${o.phone}`)} testID="order-call-button" />
              <Button title="WhatsApp" icon="logo-whatsapp" variant="secondary" style={{ flex: 1 }} onPress={() => Linking.openURL(`https://wa.me/${waNumber}`)} testID="order-whatsapp-button" />
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.section}>Ürünler</Text>
            {o.items.map((it) => (
              <View key={it.product_id} style={styles.item}>
                <Text style={styles.qty}>{it.qty}×</Text>
                <Text style={styles.itemName}>{it.name}</Text>
                <Text style={styles.itemPrice}>{tl(it.line_total)}</Text>
              </View>
            ))}
            <View style={styles.sumRow}><Text style={styles.sumLbl}>Ara toplam</Text><Text style={styles.sumLbl}>{tl(o.subtotal)}</Text></View>
            <View style={styles.sumRow}><Text style={styles.sumLbl}>Teslimat</Text><Text style={styles.sumLbl}>{o.delivery_fee ? tl(o.delivery_fee) : "Ücretsiz"}</Text></View>
            <View style={styles.sumRow}><Text style={styles.totLbl}>Toplam</Text><Text style={styles.tot} testID="order-total">{tl(o.total)}</Text></View>
          </View>

          <View style={styles.card}>
            <Text style={styles.section}>Durumu Güncelle</Text>
            <View style={styles.statusGrid}>
              {FLOW.map((s) => (
                <Pressable
                  key={s}
                  testID={`set-status-${s}`}
                  onPress={() => setStatus(s)}
                  disabled={!!busy || o.status === s}
                  style={[styles.statusBtn, o.status === s && styles.statusBtnActive]}
                >
                  {busy === s ? <ActivityIndicator color={colors.brandPrimary} /> : (
                    <Text style={[styles.statusTxt, o.status === s && styles.statusTxtActive]}>{STATUS_LABELS[s]}</Text>
                  )}
                </Pressable>
              ))}
            </View>
            {o.status !== "cancelled" && (
              <Button title="Siparişi İptal Et" variant="danger" onPress={() => setStatus("cancelled")} loading={busy === "cancelled"} testID="set-status-cancelled" style={{ marginTop: 12 }} />
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surfaceSecondary },
  header: { flexDirection: "row", alignItems: "center", backgroundColor: c.surface, paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.border },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  htitle: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "700", color: c.onSurface },
  card: { backgroundColor: c.surface, borderRadius: 12, padding: 16, borderWidth: 1, borderColor: c.border },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  meta: { fontSize: 12, color: c.muted },
  name: { fontSize: 20, fontWeight: "800", color: c.onSurface, marginTop: 12, marginBottom: 8 },
  infoRow: { flexDirection: "row", gap: 8, alignItems: "flex-start", marginTop: 6 },
  info: { flex: 1, fontSize: 15, color: c.onSurfaceSecondary },
  note: { backgroundColor: c.brandTertiary, borderRadius: 12, padding: 12, marginTop: 12 },
  noteLbl: { fontSize: 12, fontWeight: "700", color: c.onBrandTertiary },
  noteText: { fontSize: 15, color: c.onSurface, marginTop: 2 },
  actions: { flexDirection: "row", gap: 8, marginTop: 16 },
  section: { fontSize: 16, fontWeight: "800", color: c.onSurface, marginBottom: 8 },
  item: { flexDirection: "row", alignItems: "center", paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.divider, gap: 8 },
  qty: { fontWeight: "800", color: c.brandPrimary, width: 32 },
  itemName: { flex: 1, fontSize: 15, color: c.onSurface },
  itemPrice: { fontSize: 15, fontWeight: "600", color: c.onSurface },
  sumRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 8 },
  sumLbl: { fontSize: 14, color: c.muted },
  totLbl: { fontSize: 16, fontWeight: "800", color: c.onSurface },
  tot: { fontSize: 20, fontWeight: "800", color: c.brandPrimary },
  statusGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  statusBtn: { width: "48%", flexGrow: 1, height: 48, borderRadius: 12, borderWidth: 1.5, borderColor: c.borderStrong, alignItems: "center", justifyContent: "center" },
  statusBtnActive: { borderColor: c.brandPrimary, backgroundColor: c.brandTertiary },
  statusTxt: { fontSize: 14, fontWeight: "700", color: c.onSurfaceSecondary },
  statusTxtActive: { color: c.brandPrimary },
}));
