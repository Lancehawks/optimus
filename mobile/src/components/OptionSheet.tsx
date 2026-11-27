import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { radius, spacing, useTheme } from "@/lib/theme";

export type Option<T> = { value: T; label: string; description?: string };

// A bottom sheet listing choices; Android's Alert only fits three buttons.
export function OptionSheet<T>({
  visible,
  title,
  options,
  selected,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  options: Option<T>[];
  selected?: T;
  onSelect: (value: T) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: insets.bottom + spacing.md }]}>
        <Text style={[styles.title, { color: theme.muted }]}>{title}</Text>
        <ScrollView style={styles.options}>
          {options.map((option, index) => {
            const isSelected = option.value === selected;
            return (
              <Pressable
                key={`${String(option.value)}-${index}`}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                onPress={() => {
                  onClose();
                  onSelect(option.value);
                }}
                style={({ pressed }) => [styles.option, pressed && { backgroundColor: theme.pressed }]}
              >
                <View style={styles.optionText}>
                  <Text style={[styles.label, { color: theme.heading }]}>{option.label}</Text>
                  {option.description ? <Text style={[styles.description, { color: theme.muted }]}>{option.description}</Text> : null}
                </View>
                {isSelected ? <Feather name="check" size={18} color={theme.accent} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingTop: spacing.md, maxHeight: "70%" },
  title: { fontSize: 12, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.6, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  options: { flexGrow: 0 },
  option: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: 52, gap: spacing.md },
  optionText: { flex: 1, gap: 2 },
  label: { fontSize: 16 },
  description: { fontSize: 12 },
});
