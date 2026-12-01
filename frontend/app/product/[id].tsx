import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { aiProductPhoto, AiPhotoResult, api, Category, fileUrl, Product, tl } from "@/src/api";
import { BarcodeScanner } from "@/src/components/barcode-scanner";
import { useToast } from "@/src/components/toast";
import { Button, Field, haptic } from "@/src/components/ui";
import { makeStyles, useTheme } from "@/src/theme";

export default function ProductForm() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === "new";
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();

  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/categories") });
  const products = useQuery({ queryKey: ["products"], queryFn: () => api<Product[]>("/admin/products"), enabled: !isNew });
  const existing = products.data?.find((p) => p.id === id);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [inStock, setInStock] = useState(true);
  const [imagePath, setImagePath] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [permBlocked, setPermBlocked] = useState(false);
  const { barcode: barcodeParam } = useLocalSearchParams<{ barcode?: string }>();
  const [barcode, setBarcode] = useState(barcodeParam ?? "");
  const [vatRate, setVatRate] = useState(20);
  const [scanOpen, setScanOpen] = useState(false);
  const [cost, setCost] = useState("");
  const [finding, setFinding] = useState(false);
  const findWebPhoto = async () => {
    if (name.trim().length < 2 && !barcode.trim()) return toast("Önce ürün adını veya barkodu girin", "error");
    setFinding(true);
    try {
      const r = await api<{ path: string; url: string }>("/admin/find-photo", { method: "POST", body: { name: name.trim() || barcode.trim(), barcode: barcode.trim() || null } });
      setAi(null);
      setImagePath(r.path);
      setImageUrl(r.url);
      haptic("success");
      toast("Gerçek ürün fotoğrafı bulundu, kaydetmeyi unutmayın");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setFinding(false);
    }
  };
  const priceNum = parseFloat(price.replace(",", ".")) || 0;
  const costNum = parseFloat(cost.replace(",", "."));
  const profit = cost.trim() && priceNum > 0 && !isNaN(costNum) ? priceNum - costNum : null;
  const [stock, setStock] = useState("");
  const [ai, setAi] = useState<AiPhotoResult | null>(null);
  const [useOriginal, setUseOriginal] = useState(false);

  const onStockChange = (t: string) => {
    const v = t.replace(/\D/g, "");
    setStock(v);
    if (v !== "") setInStock(parseInt(v, 10) > 0);
  };

  const chooseVariant = (original: boolean) => {
    if (!ai) return;
    const v = original || !ai.cleaned ? ai.original : ai.cleaned;
    setUseOriginal(original);
    setImagePath(v.path);
    setImageUrl(v.url);
  };

  useEffect(() => {
    if (existing) {
      setName(existing.name);
      setDescription(existing.description);
      setPrice(String(existing.price).replace(".", ","));
      setCategoryId(existing.category_id);
      setInStock(existing.in_stock);
      setImagePath(existing.image_path);
      setImageUrl(existing.image_url);
      setStock(existing.stock_qty === null || existing.stock_qty === undefined ? "" : String(existing.stock_qty));
      setBarcode(existing.barcode ?? "");
      setVatRate(existing.vat_rate ?? 20);
      setCost(existing.cost_price != null ? String(existing.cost_price).replace(".", ",") : "");
    }
  }, [existing]);

  useEffect(() => {
    if (isNew && !categoryId && categories.data?.length) setCategoryId(categories.data[0].id);
  }, [isNew, categoryId, categories.data]);

  const pick = async (source: "camera" | "library") => {
    setPermBlocked(false);
    const getPerm = source === "camera" ? ImagePicker.getCameraPermissionsAsync : ImagePicker.getMediaLibraryPermissionsAsync;
    const reqPerm = source === "camera" ? ImagePicker.requestCameraPermissionsAsync : ImagePicker.requestMediaLibraryPermissionsAsync;
    let perm = await getPerm();
    if (!perm.granted && perm.canAskAgain) perm = await reqPerm();
    if (!perm.granted) {
      if (!perm.canAskAgain) setPermBlocked(true);
      else toast("Fotoğraf eklemek için izin gerekli", "error");
      return;
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.7 };
    const res = source === "camera" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.[0]) return;
    setUploading(true);
    try {
      const r = await aiProductPhoto(res.assets[0]);
      setAi(r);
      setUseOriginal(!r.cleaned);
      const v = r.cleaned ?? r.original;
      setImagePath(v.path);
      setImageUrl(v.url);
      const s = r.suggestion;
      if (s) {
        if (s.name && (isNew || !name.trim())) setName(s.name);
        if (s.description && (isNew || !description.trim())) setDescription(s.description);
        if (s.price && (isNew || !price.trim())) setPrice(String(s.price).replace(".", ","));
        if (s.category_id && isNew) setCategoryId(s.category_id);
      }
      haptic("success");
      toast(r.cleaned ? "Yapay zeka fotoğrafı düzenledi ve bilgileri doldurdu" : "Fotoğraf yüklendi, bilgiler dolduruldu");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    const p = parseFloat(price.replace(",", "."));
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = "Ürün adı gerekli";
    if (!(p > 0)) errs.price = "Geçerli bir fiyat girin";
    if (!categoryId) errs.category = "Kategori seçin";
    if (stock === "") errs.stock = "Stok adedi girin";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const stockQty = parseInt(stock, 10);
      const origStock = existing?.stock_qty === null || existing?.stock_qty === undefined ? "" : String(existing.stock_qty);
      const stockChanged = isNew || stock !== origStock;
      const body: Record<string, any> = { name: name.trim(), description: description.trim(), price: p, category_id: categoryId, image_path: imagePath, in_stock: stockQty > 0 && inStock, barcode: barcode.trim() || null, vat_rate: vatRate, cost_price: cost.trim() && !isNaN(costNum) ? costNum : null };
      if (stockChanged) body.stock_qty = stockQty; // unchanged stock is not sent, so orders placed meanwhile aren't overwritten
      await api(isNew ? "/admin/products" : `/admin/products/${id}`, { method: isNew ? "POST" : "PUT", body });
      await qc.invalidateQueries({ queryKey: ["products"] });
      haptic("success");
      toast(isNew ? "Ürün eklendi" : "Ürün güncellendi");
      router.back();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  if (!isNew && products.isLoading) {
    return <View style={[styles.root, { alignItems: "center", justifyContent: "center" }]}><ActivityIndicator color={colors.brandPrimary} /></View>;
  }

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.back} testID="product-back-button">
          <Ionicons name="close" size={26} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.htitle}>{isNew ? "Yeni Ürün" : "Ürünü Düzenle"}</Text>
        <View style={{ width: 44 }} />
      </View>
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 32 }}>
        <View style={styles.photo} testID="product-photo">
          {uploading ? (
            <View style={{ alignItems: "center", gap: 8 }} testID="ai-processing">
              <ActivityIndicator color={colors.brandPrimary} />
              <Text style={styles.photoHint}>Yapay zeka arka planı temizliyor...</Text>
              <Text style={styles.aiSub}>Bu işlem 10-30 saniye sürebilir</Text>
            </View>
          ) : imageUrl ? (
            <Image source={{ uri: fileUrl(imageUrl)! }} style={{ width: "100%", height: "100%" }} contentFit="contain" transition={200} />
          ) : (
            <>
              <Ionicons name="sparkles-outline" size={40} color={colors.brandPrimary} />
              <Text style={styles.photoHint}>Fotoğraf çek veya yükle</Text>
              <Text style={styles.aiSub}>Yapay zeka arka planı temizler ve bilgileri doldurur</Text>
            </>
          )}
        </View>
        <View style={styles.photoBtns}>
          <Button title="Kamera" icon="camera-outline" variant="secondary" style={{ flex: 1 }} onPress={() => pick("camera")} testID="photo-camera-button" />
          <Button title="Galeri" icon="images-outline" variant="secondary" style={{ flex: 1 }} onPress={() => pick("library")} testID="photo-library-button" />
        </View>
        {ai?.cleaned && !uploading && (
          <View style={styles.variantRow} testID="ai-variant-toggle">
            <Pressable onPress={() => chooseVariant(false)} style={[styles.variant, !useOriginal && styles.variantActive]} testID="ai-variant-cleaned">
              <Ionicons name="sparkles" size={16} color={!useOriginal ? colors.onBrandPrimary : colors.brandPrimary} />
              <Text style={[styles.variantText, !useOriginal && { color: colors.onBrandPrimary }]}>AI Düzenlenmiş</Text>
            </Pressable>
            <Pressable onPress={() => chooseVariant(true)} style={[styles.variant, useOriginal && styles.variantActive]} testID="ai-variant-original">
              <Ionicons name="image-outline" size={16} color={useOriginal ? colors.onBrandPrimary : colors.brandPrimary} />
              <Text style={[styles.variantText, useOriginal && { color: colors.onBrandPrimary }]}>Orijinal</Text>
            </Pressable>
          </View>
        )}
        {ai?.suggestion && !uploading && (
          <Text style={styles.aiNote} testID="ai-filled-note">✨ Bilgiler yapay zeka ile dolduruldu, kontrol edip düzeltebilirsiniz.</Text>
        )}
        {permBlocked && (
          <View style={styles.permBox} testID="photo-permission-blocked">
            <Text style={styles.permText}>Fotoğraf izni kapalı. Ürün görseli eklemek için ayarlardan izin verin.</Text>
            <Button title="Ayarları Aç" variant="ghost" onPress={() => Linking.openSettings()} testID="open-settings-button" />
          </View>
        )}
        {!!imagePath && <Button title="Fotoğrafı Kaldır" variant="ghost" onPress={() => { setImagePath(null); setImageUrl(null); }} testID="remove-photo-button" />}
        <Button title="İnternetten Gerçek Fotoğraf Bul" icon="globe-outline" variant="ghost" onPress={findWebPhoto} loading={finding} testID="find-web-photo-button" />

        <View style={{ height: 16 }} />
        <Field label="Ürün Adı" testID="product-name-input" value={name} onChangeText={setName} placeholder="Örn: Efes Pilsen 50cl" error={errors.name} />
        <Field label="Açıklama (isteğe bağlı)" testID="product-description-input" value={description} onChangeText={setDescription} placeholder="Kısa açıklama" />
        <Field label="Fiyat (₺)" testID="product-price-input" value={price} onChangeText={setPrice} placeholder="0" keyboardType="decimal-pad" error={errors.price} />
        <Field label="Alış Fiyatı (₺) – sadece siz görürsünüz" testID="product-cost-input" value={cost} onChangeText={setCost} placeholder="Örn: 60" keyboardType="decimal-pad" />
        {profit !== null && (
          <View style={[styles.profitBox, profit < 0 && { borderColor: colors.error }]} testID="product-profit">
            <Text style={styles.profitLbl}>Birim kâr</Text>
            <Text style={[styles.profitVal, profit < 0 && { color: colors.error }]}>{tl(profit)} • %{priceNum ? ((profit / priceNum) * 100).toFixed(1).replace(".", ",") : "0"} marj{costNum > 0 ? ` • %${((profit / costNum) * 100).toFixed(1).replace(".", ",")} kâr oranı` : ""}</Text>
          </View>
        )}
        <Field label="Stok Adedi" testID="product-stock-input" value={stock} onChangeText={onStockChange} placeholder="Örn: 24" keyboardType="number-pad" error={errors.stock} />
        <Text style={styles.aiSub}>Stok 0&apos;a düşünce ürün otomatik satıştan kalkar ve size e-posta gelir.</Text>
        <View style={{ height: 12 }} />

        <Text style={styles.label}>Barkod</Text>
        <View style={styles.barcodeRow}>
          <View style={{ flex: 1 }}>
            <Field label="" testID="product-barcode-input" value={barcode} onChangeText={(t) => setBarcode(t.replace(/\s/g, ""))} placeholder="Barkod numarası (isteğe bağlı)" keyboardType="number-pad" />
          </View>
          <Pressable onPress={() => setScanOpen(true)} style={styles.scanBtn} testID="product-scan-barcode-button">
            <Ionicons name="barcode-outline" size={24} color={colors.onBrandPrimary} />
          </Pressable>
        </View>

        <Text style={styles.label}>KDV Oranı (fiyata dahil)</Text>
        <View style={{ flexDirection: "row", gap: 8, marginBottom: 16 }}>
          {[0, 1, 10, 20].map((r) => (
            <Pressable key={r} testID={`product-vat-${r}`} onPress={() => setVatRate(r)} style={[styles.chip, { flex: 1, alignItems: "center", height: 44 }, vatRate === r && styles.chipActive]}>
              <Text style={[styles.chipText, vatRate === r && styles.chipTextActive]}>%{r}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Kategori</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ flexGrow: 0, marginBottom: 4 }}>
          {categories.data?.map((c) => (
            <Pressable key={c.id} testID={`product-category-${c.id}`} onPress={() => setCategoryId(c.id)} style={[styles.chip, categoryId === c.id && styles.chipActive]}>
              <Text style={[styles.chipText, categoryId === c.id && styles.chipTextActive]}>{c.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
        {!!errors.category && <Text style={styles.err}>{errors.category}</Text>}

        <View style={styles.stockRow}>
          <View>
            <Text style={styles.stockTitle}>Stokta</Text>
            <Text style={styles.stockSub}>Kapalıysa müşteriler “Tükendi” görür</Text>
          </View>
          <Switch testID="product-stock-switch" value={inStock} onValueChange={(v) => { if (v && stock !== "" && parseInt(stock, 10) <= 0) { toast("Önce stok adedi girin", "error"); return; } setInStock(v); }} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.surface} />
        </View>

        <Button title={isNew ? "Ürünü Ekle" : "Kaydet"} onPress={save} loading={saving} disabled={uploading} testID="product-save-button" style={{ marginTop: 24 }} />
      </KeyboardAwareScrollView>
      <BarcodeScanner visible={scanOpen} onClose={() => setScanOpen(false)} onScanned={(c) => { setBarcode(c); haptic("success"); toast(`Barkod: ${c}`); }} title="Ürün Barkodunu Okut" />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.border },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  htitle: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "700", color: c.onSurface },
  photo: { height: 260, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center", overflow: "hidden", gap: 8 },
  photoHint: { color: c.brandPrimary, fontWeight: "600" },
  aiSub: { fontSize: 12, color: c.muted, textAlign: "center" },
  aiNote: { fontSize: 13, color: c.onBrandTertiary, backgroundColor: c.brandTertiary, padding: 12, borderRadius: 12, marginTop: 12 },
  variantRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  variant: { flex: 1, height: 44, borderRadius: 999, borderWidth: 1.5, borderColor: c.brandPrimary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  variantActive: { backgroundColor: c.brandPrimary },
  variantText: { fontWeight: "700", color: c.brandPrimary, fontSize: 14 },
  photoBtns: { flexDirection: "row", gap: 8, marginTop: 12 },
  permBox: { backgroundColor: c.surfaceSecondary, borderRadius: 12, padding: 12, marginTop: 12 },
  permText: { color: c.onSurfaceSecondary, fontSize: 14 },
  label: { fontSize: 12, fontWeight: "700", color: c.onSurfaceSecondary, marginBottom: 6 },
  chip: { height: 36, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: c.borderStrong, justifyContent: "center", flexShrink: 0 },
  chipActive: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  chipText: { fontWeight: "600", color: c.onSurfaceSecondary },
  chipTextActive: { color: c.onBrandPrimary },
  err: { color: c.error, fontSize: 12, marginTop: 4 },
  stockRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 20, padding: 16, backgroundColor: c.surfaceSecondary, borderRadius: 12 },
  stockTitle: { fontSize: 16, fontWeight: "700", color: c.onSurface },
  stockSub: { fontSize: 12, color: c.muted, marginTop: 2 },
  confirm: { marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: c.surfaceSecondary },
  barcodeRow: { flexDirection: "row", gap: 8, alignItems: "flex-start", marginTop: -6 },
  profitBox: { borderWidth: 1, borderColor: c.success, borderRadius: 12, padding: 12, marginTop: -4, marginBottom: 16 },
  profitLbl: { fontSize: 12, color: c.muted, fontWeight: "700" },
  profitVal: { fontSize: 15, fontWeight: "800", color: c.success, marginTop: 2 },
  scanBtn: { width: 52, height: 48, borderRadius: 12, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center", marginTop: 6 },
}));
