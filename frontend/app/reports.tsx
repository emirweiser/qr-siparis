import Ionicons from "@react-native-vector-icons/ionicons";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, tl } from "@/src/api";
import { useToast } from "@/src/components/toast";
import { Button, Chips, EmptyState } from "@/src/components/ui";
import { makeStyles, useTheme } from "@/src/theme";

type Row = { name: string; qty: number; revenue: number; profit: number; costed?: boolean };
type Report = {
  start: string; end: string; count: number; cancelled: number; revenue: number; cash: number; card: number; avg: number; vat: number;
  profit: number; margin: number | null; days: { date: string; count: number; revenue: number; profit: number }[];
  top_products: Row[]; categories: Row[];
};
type Preset = "today" | "yesterday" | "week" | "lastweek" | "month" | "lastmonth" | "custom";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const trDate = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString("tr-TR", { day: "2-digit", month: "short", year: "numeric" });

function range(p: Preset): [Date, Date] {
  const t = new Date();
  const day = (offset: number) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + offset);
  const dow = (t.getDay() + 6) % 7; // Monday = 0
  switch (p) {
    case "yesterday": return [day(-1), day(-1)];
    case "week": return [day(-dow), t];
    case "lastweek": return [day(-dow - 7), day(-dow - 1)];
    case "month": return [new Date(t.getFullYear(), t.getMonth(), 1), t];
    case "lastmonth": return [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0)];
    default: return [t, t];
  }
}

const PRESETS: { id: Preset; label: string }[] = [
  { id: "today", label: "Bugün" }, { id: "yesterday", label: "Dün" }, { id: "week", label: "Bu Hafta" },
  { id: "lastweek", label: "Geçen Hafta" }, { id: "month", label: "Bu Ay" }, { id: "lastmonth", label: "Geçen Ay" }, { id: "custom", label: "Tarih Seç" },
];

export default function Reports() {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const [preset, setPreset] = useState<Preset>("today");
  const [custom, setCustom] = useState<[Date, Date]>(range("week"));
  const [picker, setPicker] = useState<0 | 1 | null>(null);
  const [sending, setSending] = useState(false);
  const [d1, d2] = preset === "custom" ? custom : range(preset);
  const q = useQuery({ queryKey: ["report", iso(d1), iso(d2)], queryFn: () => api<Report>(`/admin/reports/sales?start=${iso(d1)}&end=${iso(d2)}`) });
  const r = q.data;
  const maxRev = Math.max(1, ...(r?.days.map((d) => d.revenue) ?? [1]));

  const setCustomDate = (idx: 0 | 1, d?: Date) => {
    setPicker(Platform.OS === "ios" ? picker : null);
    if (!d) return;
    const next: [Date, Date] = idx === 0 ? [d, custom[1]] : [custom[0], d];
    setCustom(next[0] > next[1] ? [next[1], next[0]] : next);
  };

  const sendMonthly = async () => {
    setSending(true);
    try {
      const res = await api<{ to: string }>("/admin/report/monthly/send", { method: "POST" });
      toast(`Bu ayın kâr raporu gönderildi → ${res.to}`);
    } catch (e: any) { toast(e.message, "error"); } finally { setSending(false); }
  };

  const DateBox = ({ idx }: { idx: 0 | 1 }) =>
    Platform.OS === "web" ? (
      <TextInput testID={`report-date-${idx}`} defaultValue={iso(custom[idx])} onEndEditing={(e) => { const d = new Date(`${e.nativeEvent.text}T12:00:00`); if (!isNaN(d.getTime())) setCustomDate(idx, d); }} onBlur={(e: any) => { const d = new Date(`${e.nativeEvent.text ?? e.target?.value}T12:00:00`); if (!isNaN(d.getTime())) setCustomDate(idx, d); }} style={styles.dateBtn} placeholder="YYYY-AA-GG" />
    ) : (
      <Pressable testID={`report-date-${idx}`} onPress={() => setPicker(idx)} style={styles.dateBtn}>
        <Ionicons name="calendar-outline" size={18} color={colors.brandPrimary} />
        <Text style={styles.dateText}>{trDate(iso(custom[idx]))}</Text>
      </Pressable>
    );

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.back} testID="reports-back-button">
          <Ionicons name="chevron-back" size={24} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.htitle}>Ciro & Kâr Raporu</Text>
        <View style={{ width: 44 }} />
      </View>
      <Chips items={PRESETS} value={preset} onChange={setPreset} testIDPrefix="report-preset" />
      {preset === "custom" && (
        <View style={styles.customRow}>
          <DateBox idx={0} />
          <Text style={styles.meta}>—</Text>
          <DateBox idx={1} />
        </View>
      )}
      {picker !== null && Platform.OS !== "web" && (
        <View style={styles.pickerBox}>
          <DateTimePicker value={custom[picker]} mode="date" display={Platform.OS === "ios" ? "inline" : "default"} maximumDate={new Date()} onChange={(_, d) => setCustomDate(picker, d)} locale="tr-TR" accentColor={colors.brandPrimary} />
          {Platform.OS === "ios" && <Button title="Tamam" onPress={() => setPicker(null)} testID="report-picker-done" />}
        </View>
      )}
      {q.isLoading ? (
        <ActivityIndicator style={{ marginTop: 48 }} color={colors.brandPrimary} />
      ) : !r ? (
        <EmptyState icon="cloud-offline-outline" title="Rapor yüklenemedi" action={<Button title="Tekrar Dene" onPress={() => q.refetch()} testID="report-retry" />} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24, gap: 12 }}>
          <Text style={styles.meta} testID="report-range">{trDate(r.start)}{r.start !== r.end ? ` – ${trDate(r.end)}` : ""}</Text>
          <View style={styles.grid}>
            <View style={styles.stat}><Text style={styles.statVal} testID="report-revenue">{tl(r.revenue)}</Text><Text style={styles.statLbl}>Ciro</Text></View>
            <View style={styles.stat}><Text style={[styles.statVal, { color: colors.success }]} testID="report-profit">{tl(r.profit)}</Text><Text style={styles.statLbl}>Kâr {r.margin != null ? `(%${String(r.margin).replace(".", ",")})` : ""}</Text></View>
            <View style={styles.stat}><Text style={styles.statVal} testID="report-count">{r.count}</Text><Text style={styles.statLbl}>Sipariş{r.cancelled ? ` • ${r.cancelled} iptal` : ""}</Text></View>
            <View style={styles.stat}><Text style={styles.statVal}>{tl(r.avg)}</Text><Text style={styles.statLbl}>Ort. sepet</Text></View>
          </View>
          <View style={styles.card}>
            <View style={styles.line}><Text style={styles.meta}>Kapıda Nakit</Text><Text style={styles.val}>{tl(r.cash)}</Text></View>
            <View style={styles.line}><Text style={styles.meta}>Kapıda Kart</Text><Text style={styles.val}>{tl(r.card)}</Text></View>
            <View style={styles.line}><Text style={styles.meta}>Dahil KDV</Text><Text style={styles.val}>{tl(r.vat)}</Text></View>
          </View>
          {r.days.length > 1 && (
            <View style={styles.card} testID="report-days">
              <Text style={styles.section}>Günlük Ciro</Text>
              {r.days.slice(-31).map((d) => (
                <View key={d.date} style={styles.dayRow}>
                  <Text style={styles.dayLbl}>{new Date(`${d.date}T12:00:00`).toLocaleDateString("tr-TR", { day: "2-digit", month: "short", weekday: "short" })}</Text>
                  <View style={styles.barTrack}><View style={[styles.barFill, { width: `${(d.revenue / maxRev) * 100}%` }]} /></View>
                  <Text style={styles.dayVal}>{tl(d.revenue)}</Text>
                </View>
              ))}
            </View>
          )}
          <View style={styles.card} testID="report-top-products">
            <Text style={styles.section}>En Çok Kâr Ettiren Ürünler</Text>
            {r.top_products.length ? r.top_products.map((p, i) => (
              <View key={p.name} style={styles.line}>
                <Text style={[styles.name, { flex: 1 }]} numberOfLines={1}>{i + 1}. {p.name} <Text style={styles.meta}>×{p.qty}</Text></Text>
                <Text style={[styles.val, { color: p.costed === false ? colors.muted : colors.success }]}>{p.costed === false ? "alış fiyatı yok" : tl(p.profit)}</Text>
              </View>
            )) : <Text style={styles.meta}>Bu tarihlerde satış yok.</Text>}
          </View>
          <View style={styles.card} testID="report-categories">
            <Text style={styles.section}>Kategoriler</Text>
            {r.categories.map((c) => (
              <View key={c.name} style={styles.line}>
                <Text style={[styles.name, { flex: 1 }]}>{c.name}</Text>
                <Text style={styles.meta}>{tl(c.revenue)}  </Text>
                <Text style={[styles.val, { color: colors.success }]}>{tl(c.profit)}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.meta}>Kâr, alış fiyatı girilmiş ürünler için KDV dahil satış fiyatı üzerinden hesaplanır. Aylık kâr raporu her ayın son günü 23:50&apos;de mailinize gelir.</Text>
          <Button title="Bu Ayın Kâr Raporunu Mail Gönder" icon="mail-outline" variant="secondary" onPress={sendMonthly} loading={sending} testID="send-monthly-report-button" />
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
  customRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  dateBtn: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 8, color: c.onSurface },
  dateText: { fontWeight: "700", color: c.onSurface },
  pickerBox: { backgroundColor: c.surface, marginHorizontal: 16, borderRadius: 12, padding: 8, marginBottom: 8 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  stat: { width: "48%", flexGrow: 1, backgroundColor: c.surface, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: c.border },
  statVal: { fontSize: 20, fontWeight: "800", color: c.brandPrimary },
  statLbl: { fontSize: 12, color: c.muted, marginTop: 2 },
  card: { backgroundColor: c.surface, borderRadius: 12, padding: 16, borderWidth: 1, borderColor: c.border, gap: 4 },
  section: { fontSize: 16, fontWeight: "800", color: c.onSurface, marginBottom: 6 },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: c.divider },
  meta: { fontSize: 13, color: c.muted },
  val: { fontSize: 15, fontWeight: "700", color: c.onSurface },
  name: { fontSize: 14, fontWeight: "600", color: c.onSurface },
  dayRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 },
  dayLbl: { width: 92, fontSize: 12, color: c.onSurfaceSecondary },
  barTrack: { flex: 1, height: 10, borderRadius: 5, backgroundColor: c.surfaceTertiary, overflow: "hidden" },
  barFill: { height: 10, backgroundColor: c.brandPrimary, borderRadius: 5 },
  dayVal: { width: 84, textAlign: "right", fontSize: 12, fontWeight: "700", color: c.onSurface },
}));
