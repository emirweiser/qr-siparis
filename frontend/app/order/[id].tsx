import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Order, OrderStatus, PAYMENT_LABELS, STATUS_LABELS, tl } from "@/src/api";
import { useToast } from "@/src/components/toast";
import { useAuth } from "@/src/auth";
import { BarcodeScanner } from "@/src/components/barcode-scanner";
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
  const [scanOpen, setScanOpen] = useState(false);
  const [lastScan, setLastScan] = useState<{ ok: boolean; msg: string } | null>(null);

  const scan = async (body: { code?: string; product_id?: string; delta?: number }) => {
    try {
      const r = await api<{ order: Order; item_name: string; packed: number; qty: number; complete: boolean }>(`/admin/orders/${id}/scan`, { method: "POST", body });
      qc.setQueryData(["order", id], r.order);
      haptic(r.complete ? "success" : "light");
      const msg = r.complete ? "Tüm ürünler pakette ✓" : `${r.item_name} ${r.packed}/${r.qty}`;
      setLastScan({ ok: true, msg });
      if (r.complete) setScanOpen(false);
    } catch (e: any) {
      haptic("medium");
      setLastScan({ ok: false, msg: e.message });
      if (!scanOpen) toast(e.message, "error");
    }
  };

  const { admin } = useAuth();
  const q = useQuery({ queryKey: ["order", id], queryFn: () => api<Order>(`/admin/orders/${id}`), enabled: !!admin });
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
  const qtyTotal = o?.items.reduce((s, i) => s + i.qty, 0) ?? 0;
  const packedTotal = o?.items.reduce((s, i) => s + Math.min(i.qty, i.packed ?? 0), 0) ?? 0;
  const allPacked = qtyTotal > 0 && packedTotal >= qtyTotal;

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

          <View style={styles.card} testID="packing-card">
            <View style={styles.row}>
              <Text style={styles.section}>Paketleme</Text>
              <Text style={styles.meta} testID="packing-progress">{packedTotal}/{qtyTotal} ürün</Text>
            </View>
            <View style={styles.bar}><View style={[styles.barFill, { width: `${Math.round((packedTotal / Math.max(1, qtyTotal)) * 100)}%` }]} /></View>
            {o.items.map((it) => {
              const done = (it.packed ?? 0) >= it.qty;
              return (
                <View key={it.product_id} style={[styles.item, done && styles.itemDone]} testID={`pack-item-${it.product_id}`}>
                  <Ionicons name={done ? "checkmark-circle" : "ellipse-outline"} size={22} color={done ? colors.success : colors.muted} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName}>{it.name}</Text>
                    <Text style={styles.meta}>{it.barcode ? `Barkod: ${it.barcode}` : "Barkodsuz"} • {tl(it.line_total)}</Text>
                  </View>
                  <Pressable onPress={() => scan({ product_id: it.product_id, delta: -1 })} style={[styles.packBtn, !it.packed && styles.packBtnOff]} disabled={!it.packed} testID={`pack-dec-${it.product_id}`}>
                    <Ionicons name="remove" size={18} color={colors.onSurface} />
                  </Pressable>
                  <Text style={styles.qty} testID={`pack-count-${it.product_id}`}>{it.packed ?? 0}/{it.qty}</Text>
                  <Pressable onPress={() => scan({ product_id: it.product_id, delta: 1 })} style={[styles.packBtn, done && styles.packBtnOff]} disabled={done} testID={`pack-inc-${it.product_id}`}>
                    <Ionicons name="add" size={18} color={colors.onSurface} />
                  </Pressable>
                </View>
              );
            })}
            {allPacked ? (
              o.status === "new" || o.status === "preparing" ? (
                <Button title="Paket Hazır – Yola Çıkar" icon="checkmark-done" onPress={() => setStatus("on_the_way")} loading={busy === "on_the_way"} testID="packing-approve-button" style={{ marginTop: 12 }} />
              ) : (
                <Text style={[styles.meta, { marginTop: 8 }]} testID="packing-complete-text">Tüm ürünler paketlendi ✓</Text>
              )
            ) : (
              <Button title="Barkod Okut ve Paketle" icon="barcode-outline" onPress={() => { setLastScan(null); setScanOpen(true); if (o.status === "new") setStatus("preparing"); }} testID="packing-scan-button" style={{ marginTop: 12 }} />
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.section}>Tutar</Text>
            <View style={styles.sumRow}><Text style={styles.sumLbl}>Ara toplam</Text><Text style={styles.sumLbl}>{tl(o.subtotal)}</Text></View>
            <View style={styles.sumRow}><Text style={styles.sumLbl}>Teslimat</Text><Text style={styles.sumLbl}>{o.delivery_fee ? tl(o.delivery_fee) : "Ücretsiz"}</Text></View>
            {o.vat_total !== undefined && <View style={styles.sumRow}><Text style={styles.sumLbl}>Dahil KDV</Text><Text style={styles.sumLbl} testID="order-vat-total">{tl(o.vat_total)}</Text></View>}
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
      <BarcodeScanner
        visible={scanOpen}
        onClose={() => setScanOpen(false)}
        onScanned={(code) => scan({ code })}
        continuous
        title={o ? `Paketle #${o.order_no} • ${packedTotal}/${qtyTotal}` : "Paketle"}
        footer={lastScan ? (
          <View style={[styles.scanMsg, !lastScan.ok && styles.scanMsgErr]} testID="scan-result">
            <Ionicons name={lastScan.ok ? "checkmark-circle" : "alert-circle"} size={20} color={lastScan.ok ? colors.success : colors.error} />
            <Text style={styles.scanMsgText}>{lastScan.msg}</Text>
          </View>
        ) : <Text style={styles.meta}>Siparişteki ürünlerin barkodunu okutun</Text>}
      />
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
  itemDone: { opacity: 0.75 },
  packBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  packBtnOff: { opacity: 0.35 },
  bar: { height: 8, borderRadius: 4, backgroundColor: c.surfaceTertiary, overflow: "hidden", marginBottom: 4 },
  barFill: { height: 8, backgroundColor: c.success },
  scanMsg: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: 12, backgroundColor: c.brandTertiary },
  scanMsgErr: { backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.error },
  scanMsgText: { flex: 1, fontSize: 15, fontWeight: "700", color: c.onSurface },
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
