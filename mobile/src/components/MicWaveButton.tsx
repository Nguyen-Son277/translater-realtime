import { Mic, MicOff } from 'lucide-react-native';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useI18n } from '../i18n';
import { colors, radius } from '../theme';
import type { MicState } from '../useMicrophone';

interface MicWaveButtonProps {
  mic: MicState;
  level: number;
  canSpeak: boolean;
  onPress: () => void;
  compact?: boolean;
}

const BAR_WEIGHTS = [0.55, 1.0, 0.85, 0.6];

export function MicWaveButton({
  mic,
  level,
  canSpeak,
  onPress,
  compact = false,
}: MicWaveButtonProps) {
  const { t } = useI18n();
  const listening = mic === 'listening';
  const busy = mic === 'starting' || mic === 'stopping';
  const disabled = (mic === 'idle' && !canSpeak) || busy;

  const label =
    mic === 'starting'
      ? t('room.micStarting')
      : mic === 'stopping'
        ? t('room.micStopping')
        : listening
          ? t('room.micStop')
          : t('room.micStart');

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        compact && styles.compactButton,
        listening ? styles.listeningButton : styles.idleButton,
        pressed && !disabled && styles.pressed,
        disabled && styles.disabled,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {busy ? (
        <ActivityIndicator size="small" color={colors.surface} />
      ) : listening ? (
        <MicOff size={compact ? 18 : 20} color={colors.surface} />
      ) : (
        <Mic size={compact ? 18 : 20} color={colors.surface} />
      )}

      <Text style={[styles.label, compact && styles.compactLabel]}>{label}</Text>

      {listening ? (
        <View style={styles.waveRow} pointerEvents="none">
          {BAR_WEIGHTS.map((weight, idx) => {
            const height = Math.round(6 + Math.max(0.08, level) * weight * 16);
            return <View key={idx} style={[styles.waveBar, { height }]} />;
          })}
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: radius.pill,
    minHeight: 48,
    shadowColor: '#173F35',
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  compactButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    minHeight: 44,
  },
  idleButton: {
    backgroundColor: colors.forestPrimary,
  },
  listeningButton: {
    backgroundColor: colors.danger,
  },
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.98 }],
  },
  disabled: {
    opacity: 0.5,
  },
  label: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '700',
  },
  compactLabel: {
    fontSize: 14,
  },
  waveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 22,
    marginLeft: 2,
  },
  waveBar: {
    width: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
});
