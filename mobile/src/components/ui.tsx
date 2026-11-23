import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { radius, spacing, useTheme } from "@/lib/theme";

export function Screen({ title, children, scroll = true }: { title?: string; children: ReactNode; scroll?: boolean }) {
  const theme = useTheme();
  const body = (
    <>
      {title ? <Text style={[styles.title, { color: theme.heading }]}>{title}</Text> : null}
      {children}
    </>
  );
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.canvas }]} edges={["top"]}>
      {scroll ? <ScrollView contentContainerStyle={styles.content}>{body}</ScrollView> : <View style={styles.content}>{body}</View>}
    </SafeAreaView>
  );
}

export function Card({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>{children}</View>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <Text style={[styles.section, { color: theme.muted }]}>{children}</Text>;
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
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  title: { fontSize: 28, fontWeight: "600", marginBottom: spacing.sm },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  section: { fontSize: 12, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.6, marginTop: spacing.md },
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
