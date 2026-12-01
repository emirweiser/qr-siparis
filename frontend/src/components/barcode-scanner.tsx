import Ionicons from "@react-native-vector-icons/ionicons";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef, useState } from "react";
import { Linking, Modal, Pressable, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/src/components/ui";
import { makeStyles, useTheme } from "@/src/theme";

type Props = {
  visible: boolean;
  onClose: () => void;
  onScanned: (code: string) => void;
  title?: string;
  continuous?: boolean; // keep camera open after each scan (packing mode)
  footer?: React.ReactNode;
};

export function BarcodeScanner({ visible, onClose, onScanned, title = "Barkod Okut", continuous, footer }: Props) {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  const [perm, requestPerm] = useCameraPermissions();
  const [manual, setManual] = useState("");
  const last = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  const handle = (code: string) => {
    const now = Date.now();
    // the camera fires many times per second for the same code; ignore repeats for 1.5s
    if (code === last.current.code && now - last.current.at < 1500) return;
    last.current = { code, at: now };
    onScanned(code);
    if (!continuous) onClose();
  };

  const submitManual = () => {
    const v = manual.trim();
    if (!v) return;
    setManual("");
    onScanned(v);
    if (!continuous) onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
      <View style={styles.root}>
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <Text style={styles.title}>{title}</Text>
          <Pressable onPress={onClose} style={styles.close} testID="scanner-close-button">
            <Ionicons name="close" size={26} color={colors.onSurfaceInverse} />
          </Pressable>
        </View>
        <View style={styles.cameraBox}>
          {!perm ? null : perm.granted ? (
            <CameraView
              style={{ flex: 1 }}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e", "code128", "code39", "qr"] }}
              onBarcodeScanned={visible ? (r) => handle(r.data) : undefined}
              testID="barcode-camera"
            />
          ) : (
            <View style={styles.permBox} testID="camera-permission-box">
              <Ionicons name="barcode-outline" size={48} color={colors.onSurfaceInverse} />
              <Text style={styles.permText}>Barkod okutmak için kamera izni gerekli.</Text>
              {perm.canAskAgain ? (
                <Button title="Kameraya İzin Ver" onPress={requestPerm} testID="camera-permission-request" />
              ) : (
                <Button title="Ayarları Aç" onPress={() => Linking.openSettings()} testID="camera-open-settings" />
              )}
            </View>
          )}
          {perm?.granted && <View pointerEvents="none" style={styles.frame} />}
        </View>
        <View style={[styles.bottom, { paddingBottom: insets.bottom + 12 }]}>
          {footer}
          <View style={styles.manualRow}>
            <TextInput
              value={manual}
              onChangeText={setManual}
              placeholder="Barkodu elle yaz"
              placeholderTextColor={colors.muted}
              keyboardType="number-pad"
              onSubmitEditing={submitManual}
              style={styles.input}
              testID="manual-barcode-input"
            />
            <Button title="Tamam" onPress={submitManual} testID="manual-barcode-submit" />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surfaceInverse },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 8 },
  title: { flex: 1, color: c.onSurfaceInverse, fontSize: 18, fontWeight: "800" },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  cameraBox: { flex: 1, overflow: "hidden" },
  frame: { position: "absolute", left: "10%", right: "10%", top: "35%", height: 140, borderWidth: 3, borderColor: c.brandTertiary, borderRadius: 16 },
  permBox: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  permText: { color: c.onSurfaceInverse, fontSize: 15, textAlign: "center" },
  bottom: { backgroundColor: c.surface, paddingHorizontal: 16, paddingTop: 12, gap: 12, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  manualRow: { flexDirection: "row", gap: 8 },
  input: { flex: 1, height: 50, borderRadius: 12, borderWidth: 1, borderColor: c.borderStrong, paddingHorizontal: 12, fontSize: 16, color: c.onSurface },
}));
