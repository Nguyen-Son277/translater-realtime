import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { colors } from '../theme';

interface BrandHeaderProps {
  size?: number;
  subtitle?: string;
}

export function BrandHeader({ size = 34, subtitle }: BrandHeaderProps) {
  return (
    <View style={styles.row}>
      <Svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <Rect width="64" height="64" rx="19" fill={colors.forest} />
        <Path
          d="M20 42a17 17 0 1 1 28-18"
          stroke={colors.paper}
          strokeWidth={6.5}
          strokeLinecap="round"
        />
        <Path
          d="M49 33a17 17 0 0 1-17 14M32 33l16 17"
          stroke={colors.jade}
          strokeWidth={6.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
      <View style={styles.textWrap}>
        <Text style={styles.wordmark}>Transqora</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  textWrap: {
    flexShrink: 1,
  },
  wordmark: {
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.forest,
  },
  subtitle: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 1,
  },
});
