import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Category, fileUrl, Product, uploadImage } from "@/src/api";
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
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (existing) {
      setName(existing.name);
      setDescription(existing.description);
      setPrice(String(existing.price).replace(".", ","));
      setCategoryId(existing.category_id);
      setInStock(existing.in_stock);
      setImagePath(existing.image_path);
      setImageUrl(existing.image_url);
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
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.6, allowsEditing: true, aspect: [1, 1] };
    const res = source === "camera" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.[0]) return;
    setUploading(true);
    try {
      const up = await uploadImage(res.assets[0]);
      setImagePath(up.path);
      setImageUrl(up.url);
      toast("Fotoğraf yüklendi");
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
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const body = { name: name.trim(), description: description.trim(), price: p, category_id: categoryId, image_path: imagePath, in_stock: inStock };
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

  const remove = async () => {
    setSaving(true);
    try {
      await api(`/admin/products/${id}`, { method: "DELETE" });
      await qc.invalidateQueries({ queryKey: ["products"] });
      toast("Ürün silindi");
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
            <ActivityIndicator color={colors.brandPrimary} />
          ) : imageUrl ? (
            <Image source={{ uri: fileUrl(imageUrl)! }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
          ) : (
            <>
              <Ionicons name="image-outline" size={40} color={colors.brandPrimary} />
              <Text style={styles.photoHint}>Ürün fotoğrafı ekleyin</Text>
            </>
          )}
        </View>
        <View style={styles.photoBtns}>
          <Button title="Kamera" icon="camera-outline" variant="secondary" style={{ flex: 1 }} onPress={() => pick("camera")} testID="photo-camera-button" />
          <Button title="Galeri" icon="images-outline" variant="secondary" style={{ flex: 1 }} onPress={() => pick("library")} testID="photo-library-button" />
        </View>
        {permBlocked && (
          <View style={styles.permBox} testID="photo-permission-blocked">
            <Text style={styles.permText}>Fotoğraf izni kapalı. Ürün görseli eklemek için ayarlardan izin verin.</Text>
            <Button title="Ayarları Aç" variant="ghost" onPress={() => Linking.openSettings()} testID="open-settings-button" />
          </View>
        )}
        {!!imagePath && <Button title="Fotoğrafı Kaldır" variant="ghost" onPress={() => { setImagePath(null); setImageUrl(null); }} testID="remove-photo-button" />}

        <View style={{ height: 16 }} />
        <Field label="Ürün Adı" testID="product-name-input" value={name} onChangeText={setName} placeholder="Örn: Efes Pilsen 50cl" error={errors.name} />
        <Field label="Açıklama (isteğe bağlı)" testID="product-description-input" value={description} onChangeText={setDescription} placeholder="Kısa açıklama" />
        <Field label="Fiyat (₺)" testID="product-price-input" value={price} onChangeText={setPrice} placeholder="0" keyboardType="decimal-pad" error={errors.price} />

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
          <Switch testID="product-stock-switch" value={inStock} onValueChange={setInStock} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.surface} />
        </View>

        <Button title={isNew ? "Ürünü Ekle" : "Kaydet"} onPress={save} loading={saving} disabled={uploading} testID="product-save-button" style={{ marginTop: 24 }} />
        {!isNew && (
          confirmDelete ? (
            <View style={styles.confirm}>
              <Text style={styles.permText}>Bu ürünü silmek istediğinize emin misiniz?</Text>
              <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
                <Button title="Vazgeç" variant="secondary" style={{ flex: 1 }} onPress={() => setConfirmDelete(false)} testID="product-delete-cancel" />
                <Button title="Sil" variant="danger" style={{ flex: 1 }} onPress={remove} testID="product-delete-confirm" />
              </View>
            </View>
          ) : (
            <Button title="Ürünü Sil" variant="danger" onPress={() => setConfirmDelete(true)} testID="product-delete-button" style={{ marginTop: 12 }} />
          )
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.border },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  htitle: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "700", color: c.onSurface },
  photo: { height: 200, borderRadius: 20, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center", overflow: "hidden", gap: 8 },
  photoHint: { color: c.brandPrimary, fontWeight: "600" },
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
}));
