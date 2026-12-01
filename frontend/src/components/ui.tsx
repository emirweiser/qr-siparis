import Ionicons from "@react-native-vector-icons/ionicons";
import * as Haptics from "expo-haptics";
import React from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleProp, Text, TextInput, TextInputProps, View, ViewStyle } from "react-native";

import { OrderStatus, STATUS_LABELS } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";

export function haptic(kind: "light" | "medium" | "success" | "select" = "light") {
  if (Platform.OS === "web") return;
  if (kind === "success") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  else if (kind === "select") Haptics.selectionAsync();
  else Haptics.impactAsync(kind === "medium" ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
}

export function Button({
  title, onPress, loading, disabled, variant = "primary", icon, testID, style,
}: {
  title: string; onPress: () => void; loading?: boolean; disabled?: boolean;
  variant?: "primary" | "secondary" | "danger" | "ghost"; icon?: any; testID?: string; style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const fg = variant === "primary" ? colors.onBrandPrimary : variant === "danger" ? colors.error : colors.brandPrimary;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.btn,
        variant === "primary" && styles.btnPrimary,
        variant === "secondary" && styles.btnSecondary,
        variant === "danger" && styles.btnDanger,
        variant === "ghost" && styles.btnGhost,
        (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.8, transform: [{ scale: 0.98 }] },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={18} color={fg} />}
          <Text style={[styles.btnText, { color: fg }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Field({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        {...props}
        style={[styles.input, props.multiline && { minHeight: 88, textAlignVertical: "top", paddingTop: 12 }, !!error && { borderColor: colors.error }, props.style]}
      />
      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

export function Chips<T extends string>({
  items, value, onChange, testIDPrefix,
}: { items: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; testIDPrefix: string }) {
  const styles = useStyles();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow} contentContainerStyle={styles.chipRowContent}>
      {items.map((it) => {
        const active = it.id === value;
        return (
          <Pressable
            key={it.id}
            testID={`${testIDPrefix}-${it.id}`}
            onPress={() => { haptic("select"); onChange(it.id); }}
            style={[styles.chip, active && styles.chipActive]}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>
              {it.label}{it.count ? ` (${it.count})` : ""}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function StatusBadge({ status }: { status: OrderStatus }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const map: Record<OrderStatus, { bg: string; fg: string }> = {
    new: { bg: colors.brandPrimary, fg: colors.onBrandPrimary },
    preparing: { bg: colors.warning, fg: colors.onSurface },
    on_the_way: { bg: colors.info, fg: colors.onInfo },
    delivered: { bg: colors.brandTertiary, fg: colors.onBrandTertiary },
    cancelled: { bg: colors.surfaceTertiary, fg: colors.muted },
  };
  return (
    <View style={[styles.badge, { backgroundColor: map[status].bg }]} testID={`status-badge-${status}`}>
      <Text style={[styles.badgeText, { color: map[status].fg }]}>{STATUS_LABELS[status]}</Text>
    </View>
  );
}

export function EmptyState({ icon, title, subtitle, action }: { icon: any; title: string; subtitle?: string; action?: React.ReactNode }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.empty} testID="empty-state">
      <View style={styles.emptyIcon}><Ionicons name={icon} size={36} color={colors.brandPrimary} /></View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {!!subtitle && <Text style={styles.emptySub}>{subtitle}</Text>}
      {action}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  btn: { height: 50, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16 },
  btnPrimary: { backgroundColor: c.brandPrimary },
  btnSecondary: { backgroundColor: c.brandTertiary },
  btnDanger: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.error },
  btnGhost: { backgroundColor: "transparent" },
  btnText: { fontSize: 16, fontWeight: "700" },
  fieldWrap: { marginBottom: 16 },
  label: { fontSize: 12, fontWeight: "700", color: c.onSurfaceSecondary, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: c.borderStrong, borderRadius: 12, paddingHorizontal: 12, minHeight: 48, fontSize: 16, color: c.onSurface, backgroundColor: c.surface },
  error: { color: c.error, fontSize: 12, marginTop: 4 },
  chipRow: { height: 56, flexGrow: 0, flexShrink: 0 },
  chipRowContent: { gap: 8, paddingHorizontal: 16, alignItems: "center" },
  chip: { height: 36, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface, justifyContent: "center", flexShrink: 0 },
  chipActive: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  chipText: { fontSize: 14, fontWeight: "600", color: c.onSurfaceSecondary },
  chipTextActive: { color: c.onBrandPrimary },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, alignSelf: "flex-start" },
  badgeText: { fontSize: 12, fontWeight: "700" },
  empty: { alignItems: "center", paddingVertical: 48, paddingHorizontal: 24, gap: 8 },
  emptyIcon: { width: 80, height: 80, borderRadius: 40, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  emptyTitle: { fontSize: 16, fontWeight: "700", color: c.onSurface },
  emptySub: { fontSize: 14, color: c.muted, textAlign: "center" },
}));
