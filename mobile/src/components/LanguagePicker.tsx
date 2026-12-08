import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SUPPORTED_LOCALES, useI18n } from '../i18n';
import { colors, radius } from '../theme';

interface LanguagePickerProps {
  compact?: boolean;
}

export function LanguagePicker({ compact = false }: LanguagePickerProps) {
  const { locale, setLocale } = useI18n();

  return (
    <View style={[styles.container, compact && styles.compactContainer]}>
      {SUPPORTED_LOCALES.map((item) => {
        const active = item.code === locale;
        return (
          <Pressable
            key={item.code}
            onPress={() => setLocale(item.code)}
            style={({ pressed }) => [
              styles.pill,
              compact && styles.compactPill,
              active && styles.activePill,
              pressed && !active && styles.pressedPill,
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.label, active && styles.activeLabel]}>
              {compact ? item.short : item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: colors.tabBg,
    padding: 3,
    borderRadius: radius.md,
    gap: 3,
  },
  compactContainer: {
    borderRadius: radius.sm,
  },
  pill: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactPill: {
    flex: 0,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  activePill: {
    backgroundColor: colors.surface,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  pressedPill: {
    opacity: 0.7,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.muted,
  },
  activeLabel: {
    color: colors.forest,
  },
});
