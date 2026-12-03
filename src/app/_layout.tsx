import {
  BarlowCondensed_600SemiBold,
  BarlowCondensed_700Bold,
} from '@expo-google-fonts/barlow-condensed';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/inter';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Toaster } from 'sonner-native';

import { Button } from '@/components/Button';
import { ConfirmDialogHost } from '@/components/ConfirmDialogHost';
import { SetupRequired } from '@/components/SetupRequired';
import { colors, fonts, radius } from '@/constants/theme';
import { AuthProvider, useAuth } from '@/features/auth/AuthProvider';
import { isBackendConfigured } from '@/lib/env';
import {
  CACHE_BUSTER,
  CACHE_MAX_AGE,
  createQueryClient,
  queryPersister,
  wireNetworkAndFocus,
} from '@/lib/queryClient';
import { errorTrackingEnabled, initErrorTracking, reportError, Sentry } from '@/lib/sentry';

initErrorTracking();

// The screen the root stack falls back to when the current one goes away,
// such as the app's screens on sign-out. Without it, that's whatever sits
// just before them, which is a legal page.
export const unstable_settings = { anchor: 'sign-in' };

function RootLayout() {
  const [queryClient] = useState(() => {
    wireNetworkAndFocus();
    return createQueryClient();
  });
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
    BarlowCondensed_600SemiBold,
    BarlowCondensed_700Bold,
  });

  // If fonts fail to load, carry on with system fonts rather than block the app.
  if (!fontsLoaded && !fontError) {
    return <Loading />;
  }

  return (
    <GestureHandlerRootView style={styles.root}>
      {isBackendConfigured ? (
        <PersistQueryClientProvider
          client={queryClient}
          persistOptions={{
            persister: queryPersister,
            maxAge: CACHE_MAX_AGE,
            buster: CACHE_BUSTER,
          }}
          // Send anything logged while offline once the saved cache is back.
          onSuccess={() => queryClient.resumePausedMutations()}>
          <AuthProvider>
            <RootNavigator />
          </AuthProvider>
        </PersistQueryClientProvider>
      ) : (
        <SetupRequired />
      )}
      <Toaster
        theme="dark"
        position="top-center"
        duration={2500}
        toastOptions={{
          style: styles.toast,
          titleStyle: styles.toastTitle,
          descriptionStyle: styles.toastDescription,
        }}
      />
      <ConfirmDialogHost />
      <StatusBar style="light" />
    </GestureHandlerRootView>
  );
}

export default errorTrackingEnabled ? Sentry.wrap(RootLayout) : RootLayout;

/** Shown instead of a blank screen when something crashes; the crash is reported. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    reportError(error);
  }, [error]);
  return (
    <View style={styles.crash}>
      <Text style={styles.crashTitle}>Something went wrong</Text>
      <Text style={styles.crashBody}>
        Mat Log hit an error. Your saved data is safe. Try again, and if it keeps happening, it has
        been reported so it can be fixed.
      </Text>
      <Button title="Try again" onPress={retry} />
    </View>
  );
}

function Loading() {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.primary} size="large" />
    </View>
  );
}

function RootNavigator() {
  const { session, isLoading } = useAuth();

  if (isLoading) {
    return <Loading />;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}>
      {/* Signed out: only the auth screens exist. */}
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="sign-up" />
        <Stack.Screen name="forgot-password" />
        <Stack.Screen name="confirm-email" />
      </Stack.Protected>

      {/* Open to everyone, signed in or not. */}
      <Stack.Screen name="privacy" />
      <Stack.Screen name="terms" />

      {/* Signed in: the app. Signing out removes these from history. */}
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
    </Stack>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  crash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: 24,
    backgroundColor: colors.background,
  },
  crashTitle: {
    fontSize: 22,
    fontFamily: fonts.bold,
    color: colors.text,
    textAlign: 'center',
  },
  crashBody: {
    fontSize: 15,
    lineHeight: 22,
    fontFamily: fonts.regular,
    color: colors.textMuted,
    textAlign: 'center',
    maxWidth: 360,
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  toast: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  toastTitle: {
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  toastDescription: {
    fontFamily: fonts.regular,
    color: colors.textMuted,
  },
});
