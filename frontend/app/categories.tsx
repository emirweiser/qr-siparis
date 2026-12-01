import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Category } from "@/src/api";
import { useToast } from "@/src/components/toast";
import { Button } from "@/src/components/ui";
import { makeStyles, useTheme } from "@/src/theme";

export default function Categories() {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const cats = useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/categories") });

  const refresh = () => qc.invalidateQueries({ queryKey: ["categories"] });

  const add = async () => {
    if (!newName.trim()) return;
    setBusy(true);
    try {
      await api("/admin/categories", { method: "POST", body: { name: newName.trim(), sort: (cats.data?.length ?? 0) } });
      setNewName("");
      refresh();
      toast("Kategori eklendi");
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };

  const saveEdit = async (c: Category) => {
    if (!editing?.name.trim()) return;
    try {
      await api(`/admin/categories/${c.id}`, { method: "PUT", body: { name: editing.name.trim(), sort: c.sort } });
      setEditing(null);
      refresh();
      toast("Kategori güncellendi");
    } catch (e: any) { toast(e.message, "error"); }
  };

  const remove = async (c: Category) => {
    try {
      await api(`/admin/categories/${c.id}`, { method: "DELETE" });
      refresh();
      toast("Kategori silindi");
    } catch (e: any) { toast(e.message, "error"); }
  };

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.back} testID="categories-back-button">
          <Ionicons name="chevron-back" size={24} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.htitle}>Kategoriler</Text>
        <View style={{ width: 44 }} />
      </View>
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24, gap: 8 }}>
        <View style={styles.addRow}>
          <TextInput testID="new-category-input" value={newName} onChangeText={setNewName} placeholder="Yeni kategori adı" placeholderTextColor={colors.muted} style={styles.input} onSubmitEditing={add} />
          <Button title="Ekle" onPress={add} loading={busy} testID="add-category-button" />
        </View>
        {cats.isLoading && <ActivityIndicator color={colors.brandPrimary} />}
        {cats.data?.map((c) => (
          <View key={c.id} style={styles.row} testID={`category-row-${c.id}`}>
            {editing?.id === c.id ? (
              <>
                <TextInput autoFocus value={editing.name} onChangeText={(t) => setEditing({ id: c.id, name: t })} style={[styles.input, { flex: 1 }]} testID={`edit-category-input-${c.id}`} />
                <Pressable onPress={() => saveEdit(c)} style={styles.icon} testID={`save-category-${c.id}`}><Ionicons name="checkmark" size={22} color={colors.brandPrimary} /></Pressable>
              </>
            ) : (
              <>
                <Text style={styles.name}>{c.name}</Text>
                <Pressable onPress={() => setEditing({ id: c.id, name: c.name })} style={styles.icon} testID={`edit-category-${c.id}`}><Ionicons name="create-outline" size={20} color={colors.onSurfaceSecondary} /></Pressable>
                <Pressable onPress={() => remove(c)} style={styles.icon} testID={`delete-category-${c.id}`}><Ionicons name="trash-outline" size={20} color={colors.error} /></Pressable>
              </>
            )}
          </View>
        ))}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surfaceSecondary },
  header: { flexDirection: "row", alignItems: "center", backgroundColor: c.surface, paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.border },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  htitle: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "700", color: c.onSurface },
  addRow: { flexDirection: "row", gap: 8, marginBottom: 8 },
  input: { flex: 1, height: 50, borderRadius: 12, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface, paddingHorizontal: 12, fontSize: 16, color: c.onSurface },
  row: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: c.surface, borderRadius: 12, paddingLeft: 16, paddingRight: 4, minHeight: 56, borderWidth: 1, borderColor: c.border },
  name: { flex: 1, fontSize: 16, fontWeight: "600", color: c.onSurface },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
}));
