import { Globe2, ShieldCheck, Smartphone } from 'lucide-react-native';
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useI18n } from '../../src/i18n';
import { colors, radius } from '../../src/theme';

export default function GuideScreen() {
  const { t } = useI18n();

  const items = [
    {
      icon: Smartphone,
      title: t('guide.card1Title'),
      body: t('guide.card1Body'),
    },
    {
      icon: Globe2,
      title: t('guide.card2Title'),
      body: t('guide.card2Body'),
    },
    {
      icon: ShieldCheck,
      title: t('guide.card3Title'),
      body: t('guide.card3Body'),
    },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>{t('guide.title')}</Text>
        <Text style={styles.subtitle}>{t('guide.subtitle')}</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <View key={item.title} style={styles.card}>
              <View style={styles.iconCircle}>
                <Icon size={22} color={colors.forest} />
              </View>
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.cardBody}>{item.body}</Text>
            </View>
          );
        })}

        <View style={styles.noteBox}>
          <Text style={styles.noteText}>{t('guide.phase4Note')}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  header: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 14,
    backgroundColor: colors.surfaceTint,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.ink,
  },
  subtitle: {
    fontSize: 14,
    color: colors.muted,
    marginTop: 4,
  },
  scroll: {
    padding: 16,
    gap: 12,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    backgroundColor: colors.jadeSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.ink,
    marginBottom: 6,
  },
  cardBody: {
    fontSize: 14,
    lineHeight: 21,
    color: colors.muted,
  },
  noteBox: {
    backgroundColor: colors.surfaceWarm,
    borderRadius: radius.md,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  noteText: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
  },
});
