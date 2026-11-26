/**
 * The app shell: Instrument Sans, the data cache, who's signed in, and a stack with the tabs, sign-in, the drive
 * page and the registration on top. The splash screen stays until the font and the session are known.
 */
import { InstrumentSans_400Regular, InstrumentSans_500Medium, InstrumentSans_600SemiBold, InstrumentSans_700Bold, useFonts } from '@expo-google-fonts/instrument-sans';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { queryClient, SessionProvider, useSession } from '@/lib/session';
import { C } from '@/theme/tokens';

void SplashScreen.preventAutoHideAsync();

function Shell() {
  const { loading } = useSession();
  const [fonts] = useFonts({ InstrumentSans_400Regular, InstrumentSans_500Medium, InstrumentSans_600SemiBold, InstrumentSans_700Bold });
  const ready = fonts && !loading;
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: 'fade', animationDuration: 280 }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="sign-in" options={{ animation: 'fade', animationDuration: 420 }} />
        <Stack.Screen name="drive/[id]" options={{ animation: 'ios_from_right' }} />
        <Stack.Screen name="bookings" options={{ animation: 'ios_from_right' }} />
        <Stack.Screen name="register" options={{ animation: 'ios_from_right' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <Shell />
        </SessionProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
