import type { ReactNode } from "react";
import Feather from "@expo/vector-icons/Feather";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { radius, spacing, useTheme } from "@/lib/theme";

export type IconName = keyof typeof Feather.glyphMap;

export function Screen({
  title,
  subtitle,
  actions,
  children,
  scroll = true,
  refreshing,
  onRefresh,
  edges = ["top"],
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  edges?: ("top" | "bottom")[];
}) {
  const theme = useTheme();
  const header = title || actions ? (
    <View style={styles.header}>
      <View style={styles.headerText}>
        {title ? <Text style={[styles.title, { color: theme.heading }]} numberOfLines={1}>{title}</Text> : null}
        {subtitle ? <Text style={[styles.subtitle, { color: theme.muted }]}>{subtitle}</Text> : null}
      </View>
      {actions ? <View style={styles.headerActions}>{actions}</View> : null}
    </View>
  ) : null;
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.canvas }]} edges={edges}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} colors={[theme.accent]} tintColor={theme.accent} /> : undefined}
        >
          {header}
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, styles.fill]}>
          {header}
          {children}
        </View>
      )}
    </SafeAreaView>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
  color,
  badge,
}: {
  icon: IconName;
  onPress: () => void;
  label: string;
  color?: string;
  badge?: number;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, { borderColor: theme.border, backgroundColor: theme.surface }, pressed && { opacity: 0.6 }]}
    >
      <Feather name={icon} size={18} color={color ?? theme.heading} />
      {badge ? (
        <View style={[styles.badge, { backgroundColor: theme.accent }]}>
          <Text style={styles.badgeText}>{badge > 99 ? "99+" : badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function Checkbox({ checked, onPress, label, round = false }: { checked: boolean; onPress: () => void; label: string; round?: boolean }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      hitSlop={10}
      onPress={onPress}
      style={[
        styles.checkbox,
        { borderRadius: round ? 11 : 5, borderColor: checked ? theme.success : theme.borderStrong, backgroundColor: checked ? theme.success : "transparent" },
      ]}
    >
      {checked ? <Feather name="check" size={14} color="#fff" /> : null}
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, icon }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(selected) }}
      onPress={onPress}
      disabled={!onPress}
      style={[styles.chip, { borderColor: selected ? theme.accent : theme.border, backgroundColor: selected ? theme.accentSoft : theme.surface }]}
    >
      {icon ? <Feather name={icon} size={13} color={selected ? theme.accent : theme.muted} /> : null}
      <Text style={[styles.chipText, { color: selected ? theme.accent : theme.body }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export function Pill({ label, color }: { label: string; color?: string }) {
  const theme = useTheme();
  const tone = color ?? theme.muted;
  return (
    <View style={[styles.pill, { borderColor: tone }]}>
      <Text style={[styles.pillText, { color: tone }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

export function Loading() {
  const theme = useTheme();
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={theme.accent} />
    </View>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <View style={styles.empty}>
      <EmptyState title="Couldn't load this" message={message} />
      {onRetry ? <Button label="Try again" variant="secondary" onPress={onRetry} /> : null}
    </View>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <Text style={[styles.muted, { color: theme.muted }]}>{children}</Text>;
}

export function Card({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>{children}</View>;
}

export function SectionTitle({ children, action, onAction }: { children: ReactNode; action?: string; onAction?: () => void }) {
  const theme = useTheme();
  return (
    <View style={styles.sectionRow}>
      <Text style={[styles.section, { color: theme.muted }]}>{children}</Text>
      {action && onAction ? (
        <Pressable onPress={onAction} hitSlop={8}>
          <Text style={[styles.sectionAction, { color: theme.accent }]}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// A tappable list row inside a Card.
export function ListItem({
  title,
  subtitle,
  left,
  right,
  onPress,
  onLongPress,
  last,
  dimmed,
  struck,
}: {
  title: string;
  subtitle?: string;
  left?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  last?: boolean;
  dimmed?: boolean;
  struck?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={!onPress && !onLongPress}
      style={({ pressed }) => [
        styles.listItem,
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
        pressed && { backgroundColor: theme.pressed },
        dimmed && { opacity: 0.55 },
      ]}
    >
      {left}
      <View style={styles.rowText}>
        <Text
          style={[styles.rowTitle, { color: struck ? theme.muted : theme.heading }, struck && styles.struck]}
          numberOfLines={2}
        >
          {title}
        </Text>
        {subtitle ? <Text style={[styles.rowDescription, { color: theme.muted }]} numberOfLines={2}>{subtitle}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
}

export function Row({ title, description, children, last }: { title: string; description?: string; children?: ReactNode; last?: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border }]}>
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color: theme.heading }]}>{title}</Text>
        {description ? <Text style={[styles.rowDescription, { color: theme.muted }]}>{description}</Text> : null}
      </View>
      {children}
    </View>
  );
}

export function Button({
  label,
  onPress,
  variant = "primary",
  loading = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger";
  loading?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const filled = variant === "primary";
  const color = variant === "danger" ? theme.danger : filled ? theme.onAccent : theme.heading;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        filled
          ? { backgroundColor: theme.accent }
          : { borderColor: theme.border, borderWidth: 1, backgroundColor: theme.surface },
        (pressed || disabled) && { opacity: 0.6 },
      ]}
    >
      {loading ? <ActivityIndicator color={color} /> : <Text style={[styles.buttonLabel, { color }]}>{label}</Text>}
    </Pressable>
  );
}

export function TextField({ label, ...props }: TextInputProps & { label: string }) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: theme.body }]}>{label}</Text>
      <TextInput
        placeholderTextColor={theme.muted}
        style={[styles.input, { color: theme.heading, borderColor: theme.border, backgroundColor: theme.surface }]}
        {...props}
      />
    </View>
  );
}

export function EmptyState({ title, message }: { title: string; message: string }) {
  const theme = useTheme();
  return (
    <View style={styles.empty}>
      <Text style={[styles.emptyTitle, { color: theme.heading }]}>{title}</Text>
      <Text style={[styles.emptyMessage, { color: theme.muted }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  fill: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.xs },
  headerText: { flex: 1, gap: 2 },
  headerActions: { flexDirection: "row", gap: spacing.sm },
  title: { fontSize: 28, fontWeight: "600" },
  subtitle: { fontSize: 14, lineHeight: 20 },
  iconButton: { width: 40, height: 40, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center" },
  badgeText: { color: "#fff", fontSize: 10, fontWeight: "700" },
  checkbox: { width: 22, height: 22, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  chipRow: { gap: spacing.sm, paddingRight: spacing.lg },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 16, paddingHorizontal: spacing.md, height: 32 },
  chipText: { fontSize: 13, fontWeight: "500" },
  pill: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 6, paddingVertical: 1 },
  pillText: { fontSize: 11, fontWeight: "600" },
  loading: { paddingVertical: spacing.xxl, alignItems: "center" },
  muted: { fontSize: 13, lineHeight: 18 },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.md },
  sectionAction: { fontSize: 13, fontWeight: "600" },
  listItem: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: 52 },
  struck: { textDecorationLine: "line-through" },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  section: { fontSize: 12, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.6 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: 56 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15 },
  rowDescription: { fontSize: 12, lineHeight: 16 },
  button: { minHeight: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.lg },
  buttonLabel: { fontSize: 15, fontWeight: "600" },
  field: { gap: spacing.xs },
  fieldLabel: { fontSize: 13, fontWeight: "500" },
  input: { minHeight: 46, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, fontSize: 16 },
  empty: { alignItems: "center", paddingVertical: spacing.xxl, gap: spacing.sm },
  emptyTitle: { fontSize: 18, fontWeight: "600" },
  emptyMessage: { fontSize: 14, textAlign: "center", lineHeight: 20 },
});
