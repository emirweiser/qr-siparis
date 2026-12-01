import Ionicons from "@react-native-vector-icons/ionicons";
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { Linking, Pressable, ScrollView, Share, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { API, SHOP_URL } from "@/src/api";
import { useToast } from "@/src/components/toast";
import { Button } from "@/src/components/ui";
import { usesNativeTabs } from "@/src/navigation";
import { makeStyles, useTheme } from "@/src/theme";

export default function QR() {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  const toast = useToast();
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;
  const qrUrl = `${API}/qr.png?data=${encodeURIComponent(SHOP_URL)}`;

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: bottomChrome + 24 }}>
      <Text style={styles.h1}>QR Menü</Text>
      <Text style={styles.sub}>Bu QR kodu broşürünüze basın. Müşteriler okutup doğrudan sipariş verebilir.</Text>
      <View style={styles.card}>
        <View style={styles.qrBox}>
          <Image source={{ uri: qrUrl }} style={styles.qr} contentFit="contain" testID="shop-qr-image" />
        </View>
        <Pressable onPress={async () => { await Clipboard.setStringAsync(SHOP_URL); toast("Link kopyalandı"); }} style={styles.link} testID="copy-shop-link">
          <Text style={styles.linkText} numberOfLines={2} testID="shop-link-text">{SHOP_URL}</Text>
          <Ionicons name="copy-outline" size={18} color={colors.brandPrimary} />
        </Pressable>
      </View>
      <View style={{ gap: 8, marginTop: 16 }}>
        <Button title="QR Görselini Paylaş / Kaydet" icon="share-outline" onPress={() => Share.share({ message: qrUrl, url: qrUrl })} testID="share-qr-button" />
        <Button title="Menü Linkini Paylaş" icon="link-outline" variant="secondary" onPress={() => Share.share({ message: `Sipariş için menümüz: ${SHOP_URL}` })} testID="share-link-button" />
        <Button title="Müşteri Sayfasını Aç" icon="open-outline" variant="ghost" onPress={() => Linking.openURL(SHOP_URL)} testID="open-shop-button" />
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surfaceSecondary },
  h1: { fontSize: 32, fontWeight: "800", color: c.onSurface, letterSpacing: -0.5 },
  sub: { fontSize: 14, color: c.muted, marginTop: 4, marginBottom: 16 },
  card: { backgroundColor: c.surface, borderRadius: 20, padding: 20, alignItems: "center", borderWidth: 1, borderColor: c.border },
  qrBox: { padding: 12, backgroundColor: c.surface, borderRadius: 12, borderWidth: 1, borderColor: c.border },
  qr: { width: 240, height: 240 },
  link: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 16, backgroundColor: c.brandTertiary, borderRadius: 12, padding: 12, alignSelf: "stretch" },
  linkText: { flex: 1, color: c.onBrandTertiary, fontSize: 13, fontWeight: "600" },
}));
