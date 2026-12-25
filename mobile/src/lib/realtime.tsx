/**
 * The live connection to the API: new messages and match changes arrive as they
 * happen. Reconnects with backoff, and when the app returns to the foreground.
 * After every (re)connection it emits "resync", so screens refetch anything missed.
 */

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { currentToken } from './api';
import { API_URL } from './config';
import type { LiveEvent } from './types';

type Listener = (event: LiveEvent) => void;

interface RealtimeState {
  connected: boolean;
  subscribe: (listener: Listener) => () => void;
  /** Conversations with messages you haven't opened yet. */
  unread: Set<string>;
  markRead: (conversationId: string) => void;
  /** The chat on screen right now, so its messages aren't counted as unread or notified. */
  setOpenChat: (conversationId: string | null) => void;
}

const RealtimeContext = createContext<RealtimeState | null>(null);
const SOCKET_URL = API_URL.replace(/^http/, 'ws') + '/v1/ws';
let openChatId: string | null = null;

export function openChat() {
  return openChatId;
}

export function RealtimeProvider({ profileId, children }: { profileId: string | null; children: ReactNode }) {
  const [connected, setConnected] = useState(false);
  const [unread, setUnread] = useState<Set<string>>(new Set());
  const listeners = useRef(new Set<Listener>());

  const emit = useCallback((event: LiveEvent) => {
    listeners.current.forEach((listener) => listener(event));
    if (event.type === 'message' && event.message.sender_id !== profileId && event.conversation_id !== openChatId) {
      setUnread((current) => new Set(current).add(event.conversation_id));
    }
  }, [profileId]);

  useEffect(() => {
    if (!profileId) return;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let delay = 1000;
    let stopped = false;

    async function open() {
      if (stopped || socket) return;
      const token = await currentToken();
      if (!token || stopped) return;
      const ws = new WebSocket(SOCKET_URL);
      socket = ws;
      ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }));
      ws.onmessage = (message) => {
        let event: { type?: string };
        try {
          event = JSON.parse(String(message.data));
        } catch {
          return;
        }
        if (event.type === 'ready') {
          delay = 1000;
          setConnected(true);
          emit({ type: 'resync' });
        } else if (event.type === 'message' || event.type === 'matches') {
          emit(event as LiveEvent);
        }
      };
      ws.onclose = () => {
        if (socket === ws) socket = null;
        setConnected(false);
        if (stopped) return;
        // 4401: the token expired; the next attempt fetches a fresh one.
        retry = setTimeout(open, delay);
        delay = Math.min(delay * 2, 30000);
      };
      ws.onerror = () => ws.close();
    }

    open();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (retry) clearTimeout(retry);
        delay = 1000;
        open();
      }
    });
    return () => {
      stopped = true;
      appState.remove();
      if (retry) clearTimeout(retry);
      socket?.close();
    };
  }, [profileId, emit]);

  const subscribe = useCallback((listener: Listener) => {
    listeners.current.add(listener);
    return () => { listeners.current.delete(listener); };
  }, []);

  const markRead = useCallback((conversationId: string) => {
    setUnread((current) => {
      if (!current.has(conversationId)) return current;
      const next = new Set(current);
      next.delete(conversationId);
      return next;
    });
  }, []);

  const setOpenChat = useCallback((conversationId: string | null) => { openChatId = conversationId; }, []);

  return (
    <RealtimeContext.Provider value={{ connected, subscribe, unread, markRead, setOpenChat }}>
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime() {
  const value = useContext(RealtimeContext);
  if (!value) throw new Error('useRealtime must be used inside RealtimeProvider');
  return value;
}

/** Run `handler` for each live event while the component is mounted. */
export function useLiveEvents(handler: Listener) {
  const { subscribe } = useRealtime();
  const latest = useRef(handler);
  useEffect(() => { latest.current = handler; }, [handler]);
  useEffect(() => subscribe((event) => latest.current(event)), [subscribe]);
}
