/**
 * A conversation. New messages arrive live over the realtime connection; the
 * whole conversation is refetched after any reconnection, so nothing is missed.
 */

import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Body, ErrorText, Loading } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { useLiveEvents, useRealtime } from '../../lib/realtime';
import { useSession } from '../../lib/session';
import { colors, fonts, radius, space } from '../../lib/theme';
import type { Conversation, Message } from '../../lib/types';

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useSession();
  const [chat, setChat] = useState<Conversation | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const list = useRef<FlatList>(null);

  const load = useCallback(async () => {
    try {
      setChat(await api.conversation(id));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this chat.');
    }
  }, [id]);

  const { markRead, setOpenChat } = useRealtime();
  useFocusEffect(useCallback(() => {
    load();
    setOpenChat(id);
    markRead(id);
    return () => setOpenChat(null);
  }, [load, id, markRead, setOpenChat]));

  useLiveEvents((event) => {
    if (event.type === 'message' && event.conversation_id === id) {
      setChat((current) => current && { ...current, messages: addMessage(current.messages, event.message) });
    } else if (event.type === 'resync' || event.type === 'matches') {
      load();  // Reconnected, or the match changed (the chat may have closed).
    }
  });

  useEffect(() => {
    if (chat?.messages.length) setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50);
  }, [chat?.messages.length]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const updated = await api.send(id, body);
      // The live event for this message may have arrived first: keep any messages already shown.
      setChat((current) => ({ ...updated, messages: (current?.messages ?? []).reduce(addMessage, updated.messages) }));
      setText('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Not sent. Please try again.');
    } finally {
      setSending(false);
    }
  }

  if (!chat) return error ? <View style={{ padding: space(5) }}><ErrorText>{error}</ErrorText></View> : <Loading />;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }} edges={['bottom', 'left', 'right']}>
      <Stack.Screen options={{ title: chat.other.name }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
        <FlatList
          ref={list}
          accessibilityLabel="Messages"
          data={chat.messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={styles.messages}
          ListEmptyComponent={<Body muted style={{ textAlign: 'center', marginTop: space(10) }}>You both said yes. Say hello to {chat.other.name}.</Body>}
          renderItem={({ item }) => {
            const mine = item.sender_id === me?.profile.id;
            return (
              <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                <Text style={[styles.text, mine && { color: colors.paper }]}>{item.text}</Text>
                <Text style={[styles.time, mine && { color: colors.lilac }]}>
                  {new Date(item.sent_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                </Text>
              </View>
            );
          }} />
        <ErrorText>{error}</ErrorText>
        {chat.can_send ? (
          <View style={styles.composer}>
            <TextInput
              accessibilityLabel="Message"
              style={styles.input}
              value={text}
              onChangeText={setText}
              placeholder="Write a message"
              placeholderTextColor={colors.muted}
              maxLength={1000}
              multiline
              onSubmitEditing={send} />
            <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={send}
              style={[styles.send, (!text.trim() || sending) && { opacity: 0.5 }]}>
              <Text style={styles.sendText}>Send</Text>
            </Pressable>
          </View>
        ) : (
          <Body muted style={styles.closed}>{chat.unavailable_reason}</Body>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  messages: { padding: space(4), gap: space(2), flexGrow: 1, width: '100%', maxWidth: 640, alignSelf: 'center' },
  bubble: { maxWidth: '80%', borderRadius: 20, paddingHorizontal: space(4), paddingVertical: space(2) },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.brand, borderBottomRightRadius: 6 },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderBottomLeftRadius: 6 },
  text: { fontFamily: fonts.body, fontSize: 16, lineHeight: 22, color: colors.ink },
  time: { fontFamily: fonts.body, fontSize: 11, color: colors.muted, marginTop: 2, alignSelf: 'flex-end' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: space(2), padding: space(3), borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.paper },
  input: { flex: 1, fontFamily: fonts.body, fontSize: 16, color: colors.ink, maxHeight: 120, minHeight: 44, borderRadius: 22, borderWidth: 1.5, borderColor: colors.line, paddingHorizontal: space(4), paddingVertical: space(2) },
  send: { backgroundColor: colors.pinkDeep, borderRadius: radius.pill, paddingHorizontal: space(5), minHeight: 44, justifyContent: 'center' },
  sendText: { fontFamily: fonts.body, fontWeight: '700', color: colors.paper, fontSize: 16 },
  closed: { textAlign: 'center', padding: space(5), fontSize: 14 },
});

/** Add a message once, in time order. */
function addMessage(messages: Message[], message: Message): Message[] {
  if (messages.some((m) => m.id === message.id)) return messages;
  return [...messages, message].sort((a, b) => a.sent_at.localeCompare(b.sent_at) || a.id.localeCompare(b.id));
}
