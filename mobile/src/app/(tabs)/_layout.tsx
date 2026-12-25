import { Ionicons } from '@expo/vector-icons';
import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/tabs';
import type { ColorValue } from 'react-native';

import { Loading } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { useRealtime } from '../../lib/realtime';
import { useSession } from '../../lib/session';
import { colors, fonts } from '../../lib/theme';

type IconName = keyof typeof Ionicons.glyphMap;
function icon(name: IconName) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Ionicons name={name} color={typeof color === 'string' ? color : colors.muted} size={size} />;
  };
}

export default function TabsLayout() {
  const { ready, signedIn } = useAuth();
  const { me } = useSession();
  const { unread } = useRealtime();
  if (!ready || (signedIn && me === undefined)) return <Loading />;
  if (!signedIn || !me || me.profile.status !== 'complete') return <Redirect href="/" />;
  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: colors.brand2,
      tabBarInactiveTintColor: colors.muted,
      tabBarLabelStyle: { fontFamily: fonts.body, fontSize: 12, lineHeight: 16, paddingBottom: 2 },
      tabBarStyle: { backgroundColor: colors.paper, borderTopColor: colors.line, minHeight: 60 },
      sceneStyle: { backgroundColor: colors.cream },
    }}>
      <Tabs.Screen name="introductions" options={{ title: 'Introductions', tabBarIcon: icon('heart-outline') }} />
      <Tabs.Screen name="chats" options={{
        title: 'Chats', tabBarIcon: icon('chatbubbles-outline'),
        tabBarBadge: unread.size ? unread.size : undefined, tabBarBadgeStyle: { backgroundColor: colors.pinkDeep },
      }} />
      <Tabs.Screen name="you" options={{ title: 'You', tabBarIcon: icon('person-circle-outline') }} />
    </Tabs>
  );
}
