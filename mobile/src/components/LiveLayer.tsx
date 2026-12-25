/** Live updates and notification taps for a signed-in person with a finished profile. */

import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, type ReactNode } from 'react';

import { PUSH_SUPPORTED, registerForPush, safeUrl } from '../lib/notifications';
import { RealtimeProvider } from '../lib/realtime';
import { useSession } from '../lib/session';

export function LiveLayer({ children }: { children: ReactNode }) {
  const { me } = useSession();
  const profileId = me?.profile.status === 'complete' ? me.profile.id : null;

  useEffect(() => {
    if (!profileId || !PUSH_SUPPORTED) return;
    // Permission was given before: refresh this device's registration quietly.
    registerForPush(false).catch(() => undefined);
    const open = (response: Notifications.NotificationResponse | null) => {
      const url = safeUrl(response?.notification.request.content.data?.url);
      if (url) router.push(url as never);
    };
    Notifications.getLastNotificationResponseAsync().then(open).catch(() => undefined);
    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    return () => subscription.remove();
  }, [profileId]);

  return <RealtimeProvider profileId={profileId}>{children}</RealtimeProvider>;
}
