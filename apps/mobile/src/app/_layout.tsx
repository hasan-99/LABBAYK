import { Stack } from 'expo-router';
import { useFonts } from 'expo-font';
import { Fragment, useEffect, useState, type PropsWithChildren } from 'react';
import { I18nManager, Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ConfirmHost } from '@/components/ConfirmDialog';
import { AppUpdates, appUpdatesEnabled } from '@/lib/app-updates';
import { AnimatedSplash, animatedSplashEnabled, holdNativeSplash } from '@/components/AnimatedSplash';

holdNativeSplash();

// Keep the Arabic app RTL even when the device language is English.
if (Platform.OS !== 'web') {
  I18nManager.allowRTL(true);
  I18nManager.forceRTL(true);
  I18nManager.swapLeftAndRightInRTL(false);
}

// Load only the weights used by AppText; importing the package entry loads
// every Tajawal weight into native bundles.
const Tajawal_400Regular = require('@expo-google-fonts/tajawal/400Regular/Tajawal_400Regular.ttf');
const Tajawal_500Medium = require('@expo-google-fonts/tajawal/500Medium/Tajawal_500Medium.ttf');
const Tajawal_700Bold = require('@expo-google-fonts/tajawal/700Bold/Tajawal_700Bold.ttf');
const Tajawal_800ExtraBold = require('@expo-google-fonts/tajawal/800ExtraBold/Tajawal_800ExtraBold.ttf');
const Tajawal_900Black = require('@expo-google-fonts/tajawal/900Black/Tajawal_900Black.ttf');

// On the web expo-router hands every screen zero safe-area insets. An iPhone that opens the app from its
// home screen draws the page under the status bar and the home bar, so the real insets are measured here
// and every screen pads itself as it does in the installed app. Browsers without such bars measure zero.
function WebSafeArea({ children }: PropsWithChildren) {
  return Platform.OS === 'web' ? <SafeAreaProvider style={{ flex: 1 }}>{children}</SafeAreaProvider> : <Fragment>{children}</Fragment>;
}

export default function RootLayout() {
  const [loaded, fontError] = useFonts({ Tajawal_400Regular, Tajawal_500Medium, Tajawal_700Bold, Tajawal_800ExtraBold, Tajawal_900Black });
  const [useFallback, setUseFallback] = useState(false);
  const ready = loaded || (Platform.OS === 'web' && (!!fontError || useFallback));
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (ready) {
      document.getElementById('web-launch')?.remove();
      return;
    }
    const timer = setTimeout(() => setUseFallback(true), 800);
    return () => clearTimeout(timer);
  }, [ready]);
  useEffect(() => {
    if (Platform.OS !== 'web' || __DEV__ || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  }, []);
  const [splashDone, setSplashDone] = useState(!animatedSplashEnabled);
  // Fonts load in a moment; a spinner here was a second loading screen before the skeleton.
  // The opening animation sits on top in the same place either way, so it never restarts.
  return (
    <View style={{ flex: 1, backgroundColor: '#0B1411' }}>
      {appUpdatesEnabled ? <AppUpdates /> : null}
      <WebSafeArea>
        {ready ? <><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#0B1411' } }} /><ConfirmHost /></> : null}
        {splashDone ? null : <AnimatedSplash onDone={() => setSplashDone(true)} />}
      </WebSafeArea>
    </View>
  );
}
