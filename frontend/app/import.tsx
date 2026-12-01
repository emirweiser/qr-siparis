import Ionicons from "@react-native-vector-icons/ionicons";
import { useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, API, getToken } from "@/src/api";
import { useToast } from "@/src/components/toast";
import { Button, haptic } from "@/src/components/ui";
import { makeStyles, useTheme } from "@/src/theme";
import { uploadForm } from "@/src/utils/upload";

type Job = { id: string; status: "running" | "done"; total: number; processed: number; results: { name: string; action: string; error: string | null }[] };

export default function ImportScreen() {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [genImages, setGenImages] = useState(true);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const poll = (id: string) => {
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(async () => {
      try {
        const j = await api<Job>(`/admin/import/${id}`);
        setJob(j);
        if (j.status === "done") {
          if (timer.current) clearInterval(timer.current);
          qc.invalidateQueries({ queryKey: ["products"] });
          qc.invalidateQueries({ queryKey: ["categories"] });
          haptic("success");
          toast(`${j.total} ürün işlendi`);
        }
      } catch {}
    }, 3000);
  };

  const refreshPhotos = async () => {
    setBusy(true);
    try {
      const data = await api<{ id: string; total: number }>("/admin/products/refresh-photos", { method: "POST" });
      setJob({ id: data.id, status: "running", total: data.total, processed: 0, results: [] });
      poll(data.id);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel", "text/csv", "text/comma-separated-values", "*/*"],
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    setBusy(true);
    try {
      const token = getToken();
      const r = await uploadForm(`${API}/admin/import`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        fields: { gen_images: genImages ? "1" : "0" },
        files: { file: { uri: a.uri, name: a.name, mimeType: a.mimeType ?? undefined } },
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "Dosya yüklenemedi");
      setJob({ id: data.id, status: "running", total: data.total, processed: 0, results: [] });
      poll(data.id);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const pct = job ? Math.round((job.processed / Math.max(1, job.total)) * 100) : 0;

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.back} testID="import-back-button">
          <Ionicons name="chevron-back" size={24} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.htitle}>Excel ile Ürün Ekle</Text>
        <View style={{ width: 44 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24, gap: 12 }}>
        <View style={styles.card}>
          <Text style={styles.title}>Dosya formatı</Text>
          <Text style={styles.body}>Excel (.xlsx) veya CSV dosyasının ilk satırına şu başlıkları yazın:</Text>
          <View style={styles.table}>
            {["Ürün Adı", "Stok", "Fiyat", "Alış Fiyatı", "Kategori", "Barkod", "KDV"].map((h, i) => (
              <View key={h} style={[styles.cell, i < 2 && styles.cellReq]}>
                <Text style={[styles.cellText, i < 2 && { color: colors.onBrandPrimary }]}>{h}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.small}>Ürün Adı ve Stok zorunlu. Fiyat boşsa yapay zeka tahmin eder, kategori boşsa otomatik seçilir. KDV: 0, 1, 10 veya 20 (boşsa alkol/tütün %20, diğerleri %1). Aynı barkod veya isimde ürün varsa stoğu güncellenir.</Text>
        </View>

        <View style={[styles.card, styles.row]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Gerçek ürün fotoğrafı bulunsun</Text>
            <Text style={styles.small}>Barkod veya ürün adıyla internetteki ürün veritabanında (Open Food Facts) gerçek fotoğraf aranır. Bulunamazsa fotoğrafı kendiniz çekebilirsiniz.</Text>
          </View>
          <Switch testID="import-gen-images-switch" value={genImages} onValueChange={setGenImages} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.surface} />
        </View>

        <Button title="Excel / CSV Dosyası Seç" icon="cloud-upload-outline" onPress={pick} loading={busy} disabled={job?.status === "running"} testID="import-pick-file-button" />
        <Button title="Yapay Zeka Fotoğraflarını Gerçek Fotoğrafla Değiştir" icon="images-outline" variant="secondary" onPress={refreshPhotos} loading={busy} disabled={job?.status === "running"} testID="refresh-photos-button" />

        {job && (
          <View style={styles.card} testID="import-progress">
            <View style={styles.row}>
              <Text style={styles.title}>{job.status === "done" ? ((job as any).interrupted ? "Yarıda kesildi, dosyayı tekrar yükleyin" : "Tamamlandı") : "İşleniyor..."}</Text>
              {job.status === "running" && <ActivityIndicator color={colors.brandPrimary} />}
            </View>
            <View style={styles.bar}><View style={[styles.barFill, { width: `${pct}%` }]} /></View>
            <Text style={styles.small} testID="import-progress-text">{job.processed} / {job.total} ürün</Text>
            {job.results.map((r, i) => (
              <View key={`${r.name}-${i}`} style={styles.resRow}>
                <Ionicons name={r.action === "hata" ? "close-circle" : "checkmark-circle"} size={18} color={r.action === "hata" ? colors.error : colors.success} />
                <Text style={styles.resName} numberOfLines={1}>{r.name}</Text>
                <Text style={styles.resAct}>{r.action}</Text>
              </View>
            ))}
            {job.status === "done" && <Button title="Ürünlere Dön" variant="secondary" onPress={() => router.back()} testID="import-done-button" style={{ marginTop: 12 }} />}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surfaceSecondary },
  header: { flexDirection: "row", alignItems: "center", backgroundColor: c.surface, paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.border },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  htitle: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "700", color: c.onSurface },
  card: { backgroundColor: c.surface, borderRadius: 12, padding: 16, borderWidth: 1, borderColor: c.border, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, justifyContent: "space-between" },
  title: { fontSize: 16, fontWeight: "800", color: c.onSurface },
  body: { fontSize: 14, color: c.onSurfaceSecondary },
  small: { fontSize: 12, color: c.muted },
  table: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  cell: { width: "32%", flexGrow: 1, paddingVertical: 8, borderRadius: 6, backgroundColor: c.surfaceTertiary, alignItems: "center" },
  cellReq: { backgroundColor: c.brandPrimary },
  cellText: { fontSize: 12, fontWeight: "700", color: c.onSurfaceSecondary },
  bar: { height: 8, borderRadius: 4, backgroundColor: c.surfaceTertiary, overflow: "hidden" },
  barFill: { height: 8, backgroundColor: c.brandPrimary },
  resRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6, borderTopWidth: 1, borderTopColor: c.divider },
  resName: { flex: 1, fontSize: 14, color: c.onSurface },
  resAct: { fontSize: 12, color: c.muted },
}));
