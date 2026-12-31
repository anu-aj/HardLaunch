import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LiveLayer } from '../components/LiveLayer';
import { Loading } from '../components/ui';
import { AuthProvider } from '../lib/auth';
import { SessionProvider } from '../lib/session';
import { colors, fonts } from '../lib/theme';

export default function RootLayout() {
  const [loaded] = useFonts({
    [fonts.display]: require('../../assets/fonts/bricolage-bold.ttf'),
    [fonts.body]: require('../../assets/fonts/instrument-regular.ttf'),
    [fonts.bold]: require('../../assets/fonts/instrument-bold.ttf'),
  });
  if (!loaded) return <Loading />;
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <SessionProvider>
          <LiveLayer>
          <StatusBar style="dark" />
          <Stack screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.cream },
            headerTintColor: colors.brand,
            headerTitleStyle: { fontFamily: fonts.display, color: colors.ink },
            headerStyle: { backgroundColor: colors.cream },
            headerShadowVisible: false,
          }}>
            <Stack.Screen name="match/[id]" options={{ headerShown: true, title: '' }} />
            <Stack.Screen name="chat/[id]" options={{ headerShown: true, title: '' }} />
            <Stack.Screen name="report/[id]" options={{ headerShown: true, title: '', presentation: 'modal' }} />
          </Stack>
          </LiveLayer>
        </SessionProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
