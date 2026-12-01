import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Switch, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Category, fileUrl, Product, tl } from "@/src/api";
import { BarcodeScanner } from "@/src/components/barcode-scanner";
import { useToast } from "@/src/components/toast";
import { Button, Chips, EmptyState, haptic } from "@/src/components/ui";
import { usesNativeTabs } from "@/src/navigation";
import { makeStyles, useTheme } from "@/src/theme";

export default function Products() {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [cat, setCat] = useState("all");
  const [search, setSearch] = useState("");
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;

  const products = useQuery({ queryKey: ["products"], queryFn: () => api<Product[]>("/admin/products") });
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/categories") });

  const chipItems = useMemo(
    () => [{ id: "all", label: "Tümü" }, ...(categories.data ?? []).map((c) => ({ id: c.id, label: c.name }))],
    [categories.data],
  );
  const list = useMemo(() => {
    const s = search.trim().toLocaleLowerCase("tr");
    return (products.data ?? []).filter((p) => (cat === "all" || p.category_id === cat) && (!s || p.name.toLocaleLowerCase("tr").includes(s) || (p.barcode ?? "").includes(s)));
  }, [products.data, cat, search]);
  const catName = (id: string) => categories.data?.find((c) => c.id === id)?.name ?? "";
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmDel, setConfirmDel] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const selecting = selected.size > 0;

  const toggleSel = (pid: string) => {
    setConfirmDel(false);
    setSelected((old) => {
      const n = new Set(old);
      if (n.has(pid)) n.delete(pid);
      else n.add(pid);
      return n;
    });
  };
  const clearSel = () => { setSelected(new Set()); setConfirmDel(false); };

  const bulkDelete = async () => {
    setDeleting(true);
    try {
      const r = await api<{ deleted: number }>("/admin/products/bulk-delete", { method: "POST", body: { ids: [...selected] } });
      await qc.invalidateQueries({ queryKey: ["products"] });
      haptic("success");
      toast(`${r.deleted} ürün silindi`);
      clearSel();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setDeleting(false);
    }
  };

  const onScan = async (code: string) => {
    try {
      const p = await api<Product>(`/admin/products/by-barcode/${encodeURIComponent(code)}`);
      haptic("success");
      router.push(`/product/${p.id}`);
    } catch (e: any) {
      if (e.message !== "Bu barkodla ürün bulunamadı") {
        toast(e.message, "error");
        return;
      }
      toast("Yeni barkod: ürün olarak ekleyebilirsiniz", "info");
      router.push(`/product/new?barcode=${encodeURIComponent(code)}`);
    }
  };

  const toggleStock = async (p: Product, v: boolean) => {
    haptic("light");
    qc.setQueryData<Product[]>(["products"], (old) => old?.map((x) => (x.id === p.id ? { ...x, in_stock: v } : x)));
    try {
      await api(`/admin/products/${p.id}/stock`, { method: "PATCH", body: { in_stock: v } });
      toast(v ? `${p.name} stokta` : `${p.name} tükendi olarak işaretlendi`);
    } catch (e: any) {
      toast(e.message, "error");
      qc.invalidateQueries({ queryKey: ["products"] });
    }
  };

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <View style={styles.titleRow}>
          <Text style={styles.h1}>Ürünler</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
          <Pressable onPress={() => router.push("/import")} style={styles.catBtn} testID="import-products-button">
            <Ionicons name="document-text-outline" size={18} color={colors.brandPrimary} />
            <Text style={styles.catBtnText}>Excel</Text>
          </Pressable>
          <Pressable onPress={() => router.push("/categories")} style={styles.catBtn} testID="manage-categories-button">
            <Ionicons name="pricetags-outline" size={18} color={colors.brandPrimary} />
            <Text style={styles.catBtnText}>Kategoriler</Text>
          </Pressable>
          </View>
        </View>
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={colors.muted} />
          <TextInput testID="product-search-input" value={search} onChangeText={setSearch} placeholder="Ürün adı veya barkod ara" placeholderTextColor={colors.muted} style={styles.searchInput} />
          <Pressable onPress={() => setScanOpen(true)} style={styles.scanIcon} testID="products-scan-barcode-button">
            <Ionicons name="barcode-outline" size={24} color={colors.brandPrimary} />
          </Pressable>
        </View>
      </View>
      <Chips items={chipItems} value={cat} onChange={setCat} testIDPrefix="product-filter" />
      {products.isLoading ? (
        <ActivityIndicator style={{ marginTop: 48 }} color={colors.brandPrimary} />
      ) : products.isError ? (
        <EmptyState icon="cloud-offline-outline" title="Ürünler yüklenemedi" action={<Button title="Tekrar Dene" onPress={() => products.refetch()} testID="products-retry-button" />} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(p) => p.id}
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: bottomChrome + 96, gap: 8 }}
          refreshControl={<RefreshControl refreshing={products.isRefetching} onRefresh={() => products.refetch()} tintColor={colors.brandPrimary} />}
          ListEmptyComponent={<EmptyState icon="cube-outline" title="Ürün bulunamadı." action={<Button title="Ürün Ekle" onPress={() => router.push("/product/new")} testID="empty-add-product-button" />} />}
          renderItem={({ item }) => {
            const sel = selected.has(item.id);
            return (
            <View style={[styles.row, sel && styles.rowSelected]}>
              <Pressable
                testID={`product-row-${item.id}`}
                onPress={() => (selecting ? toggleSel(item.id) : router.push(`/product/${item.id}`))}
                onLongPress={() => { haptic("medium"); toggleSel(item.id); }}
                delayLongPress={350}
                style={({ pressed }) => [styles.rowMain, pressed && { opacity: 0.7 }]}
              >
              {selecting && (
                <Ionicons name={sel ? "checkmark-circle" : "ellipse-outline"} size={24} color={sel ? colors.error : colors.muted} testID={`product-select-${item.id}`} />
              )}
              <View style={styles.thumb}>
                {item.image_url ? (
                  <Image source={{ uri: fileUrl(item.image_url)! }} style={styles.thumbImg} contentFit="contain" transition={150} />
                ) : (
                  <Text style={styles.thumbPh}>{item.name.slice(0, 1)}</Text>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
                <Text style={styles.cat} numberOfLines={1}>{catName(item.category_id)}</Text>
                <Text style={styles.price}>{tl(item.price)}{item.cost_price != null && item.price > 0 ? <Text style={styles.margin} testID={`product-margin-${item.id}`}>  Kâr {tl(item.price - item.cost_price)} (%{(((item.price - item.cost_price) / item.price) * 100).toFixed(0)})</Text> : null}</Text>
                {item.stock_qty !== null && item.stock_qty !== undefined && (
                  <Text style={[styles.stockQty, item.stock_qty <= 5 && { color: colors.error }]} testID={`stock-qty-${item.id}`}>Stok: {item.stock_qty} adet</Text>
                )}
              </View>
              </Pressable>
              <View style={{ alignItems: "center" }}>
                <Switch
                  testID={`stock-switch-${item.id}`}
                  value={item.in_stock}
                  onValueChange={(v) => toggleStock(item, v)}
                  trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
                  thumbColor={colors.surface}
                />
                <Text style={[styles.stock, !item.in_stock && { color: colors.error }]}>{item.in_stock ? "Stokta" : "Tükendi"}</Text>
              </View>
            </View>
            );
          }}
        />
      )}
      {selecting ? (
        <View style={[styles.selBar, { bottom: bottomChrome + 16 }]} testID="selection-bar">
          {confirmDel ? (
            <>
              <Text style={styles.selText}>{selected.size} ürün silinsin mi?</Text>
              <Button title="Vazgeç" variant="secondary" onPress={() => setConfirmDel(false)} testID="bulk-delete-cancel" />
              <Button title="Evet, Sil" variant="danger" onPress={bulkDelete} loading={deleting} testID="bulk-delete-confirm" />
            </>
          ) : (
            <>
              <Pressable onPress={clearSel} style={styles.selClose} testID="selection-cancel-button">
                <Ionicons name="close" size={22} color={colors.onSurface} />
              </Pressable>
              <Text style={styles.selText}>{selected.size} seçildi</Text>
              <Button title="Sil" icon="trash-outline" variant="danger" onPress={() => setConfirmDel(true)} testID="bulk-delete-button" />
            </>
          )}
        </View>
      ) : (
      <Pressable testID="add-product-fab" onPress={() => router.push("/product/new")} style={({ pressed }) => [styles.fab, { bottom: bottomChrome + 16 }, pressed && { transform: [{ scale: 0.94 }] }]}>
        <Ionicons name="add" size={28} color={colors.onBrandPrimary} />
      </Pressable>
      )}
      <BarcodeScanner visible={scanOpen} onClose={() => setScanOpen(false)} onScanned={onScan} title="Ürün Ara: Barkod Okut" />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surfaceSecondary },
  header: { backgroundColor: c.surface, paddingHorizontal: 16, paddingBottom: 8 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  h1: { fontSize: 32, fontWeight: "800", color: c.onSurface, letterSpacing: -0.5 },
  catBtn: { flexDirection: "row", alignItems: "center", gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 999, backgroundColor: c.brandTertiary },
  catBtnText: { color: c.brandPrimary, fontWeight: "700", fontSize: 13 },
  search: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12, height: 44, borderRadius: 12, backgroundColor: c.surfaceSecondary, paddingHorizontal: 12 },
  searchInput: { flex: 1, fontSize: 16, color: c.onSurface, height: 44 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: c.surface, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: c.border },
  rowMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  rowSelected: { borderColor: c.error, backgroundColor: c.surfaceSecondary },
  scanIcon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  selBar: { position: "absolute", left: 16, right: 16, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.surface, borderRadius: 16, padding: 8, borderWidth: 1, borderColor: c.border, shadowColor: c.surfaceInverse, shadowOpacity: 0.15, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  selText: { flex: 1, fontSize: 15, fontWeight: "700", color: c.onSurface, paddingLeft: 4 },
  selClose: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  thumb: { width: 56, height: 56, borderRadius: 10, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  thumbImg: { width: 56, height: 56 },
  thumbPh: { fontSize: 22, fontWeight: "800", color: c.brandPrimary },
  name: { fontSize: 15, fontWeight: "700", color: c.onSurface },
  cat: { fontSize: 12, color: c.muted, marginTop: 1 },
  price: { fontSize: 15, fontWeight: "800", color: c.brandPrimary, marginTop: 2 },
  stock: { fontSize: 11, color: c.muted, marginTop: 2, fontWeight: "600" },
  stockQty: { fontSize: 12, color: c.onSurfaceSecondary, marginTop: 2, fontWeight: "600" },
  margin: { fontSize: 12, color: c.success, fontWeight: "700" },
  fab: { position: "absolute", right: 16, width: 60, height: 60, borderRadius: 30, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center", shadowColor: c.surfaceInverse, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
}));
