/**
 * Push notifications (iOS and Android). Permission is asked at a meaningful moment
 * from the Introductions screen, never on first launch. Web builds have no push.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { api } from './api';
import { openChat } from './realtime';

const TOKEN_KEY = 'hardlaunch.push-token';
const DISMISSED_KEY = 'hardlaunch.push-prompt-dismissed';
export const PUSH_SUPPORTED = Platform.OS !== 'web';

if (PUSH_SUPPORTED) {
  Notifications.setNotificationHandler({
    // While the app is open, skip banners for the chat already on screen.
    handleNotification: async (notification) => {
      const url = notification.request.content.data?.url;
      const onScreen = typeof url === 'string' && openChat() !== null && url === `/chat/${openChat()}`;
      return { shouldShowBanner: !onScreen, shouldShowList: true, shouldPlaySound: !onScreen, shouldSetBadge: false };
    },
  });
}

export type PushPrompt = 'ask' | 'hidden';

/** Whether to show the "turn on notifications" card. */
export async function pushPrompt(): Promise<PushPrompt> {
  if (!PUSH_SUPPORTED || !Device.isDevice) return 'hidden';
  if (await AsyncStorage.getItem(DISMISSED_KEY)) return 'hidden';
  const { status } = await Notifications.getPermissionsAsync();
  return status === 'undetermined' ? 'ask' : 'hidden';
}

export async function dismissPushPrompt() {
  await AsyncStorage.setItem(DISMISSED_KEY, '1');
}

/**
 * Ask for permission if `ask`, then register this device with the API.
 * Returns false when notifications are off or unavailable.
 */
export async function registerForPush(ask: boolean): Promise<boolean> {
  if (!PUSH_SUPPORTED || !Device.isDevice) return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Messages and introductions',
      importance: AndroidImportance.HIGH,
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && ask) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return false;
  // The EAS project ID is added to app.json by `eas init`.
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) {
    console.warn('Push notifications need an EAS project: run `npx eas-cli@latest init`.');
    return false;
  }
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await api.addPushToken(token, Platform.OS);
  await AsyncStorage.setItem(TOKEN_KEY, token);
  return true;
}

/** Stop notifications on this device: call before signing out. */
export async function unregisterPush() {
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  if (!token) return;
  await api.removePushToken(token).catch(() => undefined);
  await AsyncStorage.removeItem(TOKEN_KEY);
}

/** Only app screens can be opened from a notification. */
export function safeUrl(url: unknown): string | null {
  return typeof url === 'string' && /^\/(introductions|chats|match\/[\w-]+|chat\/[\w-]+)$/.test(url) ? url : null;
}
