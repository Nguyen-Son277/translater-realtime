import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../src/auth';
import { BrandHeader } from '../src/components/BrandHeader';
import { I18nProvider } from '../src/i18n';
import { colors } from '../src/theme';

function RootNavigator() {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    const rootSegment = segments[0];
    const inAuthGroup = rootSegment === '(auth)';
    const onJoin = rootSegment === 'join';
    const onChangePassword = rootSegment === 'change-password';

    if (!user) {
      if (!inAuthGroup && !onJoin) {
        router.replace('/(auth)/login');
      }
      return;
    }

    if (user.must_change_password) {
      if (!onChangePassword) {
        router.replace('/change-password');
      }
      return;
    }

    if (inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [loading, router, segments, user]);

  if (loading) {
    return (
      <View style={styles.splash}>
        <BrandHeader size={44} />
        <ActivityIndicator size="small" color={colors.forest} style={styles.spinner} />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.paper },
      }}
    >
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="join" options={{ presentation: 'modal' }} />
      <Stack.Screen name="create-room" options={{ presentation: 'modal' }} />
      <Stack.Screen name="rooms/[roomId]" />
      <Stack.Screen name="change-password" />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <I18nProvider>
        <AuthProvider>
          <StatusBar style="dark" />
          <RootNavigator />
        </AuthProvider>
      </I18nProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: colors.paper,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
  },
  spinner: {
    marginTop: 8,
  },
});
