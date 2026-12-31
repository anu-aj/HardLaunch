/**
 * A conversation. New messages arrive live over the realtime connection; the
 * whole conversation is refetched after any reconnection, so nothing is missed.
 */

import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionSheet, Avatar, Body, ErrorText, Heading, IconButton, Loading } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { confirm, notify } from '../../lib/confirm';
import { useLiveEvents, useRealtime } from '../../lib/realtime';
import { useSession } from '../../lib/session';
import { colors, fonts, space, type } from '../../lib/theme';
import type { Conversation, Message } from '../../lib/types';

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useSession();
  const [chat, setChat] = useState<Conversation | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [menu, setMenu] = useState(false);
  const [opener, setOpener] = useState('');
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

  // The suggested opener belongs to the introduction, so it is only fetched for an empty chat.
  const otherId = chat?.other.id;
  const needsOpener = !!chat && chat.can_send && chat.messages.length === 0;
  useEffect(() => {
    if (!needsOpener || !otherId) return;
    let current = true;
    api.matches().then((view) => {
      const match = view.matches.find((m) => m.profile.id === otherId);
      if (current && match) setOpener(match.icebreaker);
    }).catch(() => undefined);  // Only a suggestion: the chat works without it.
    return () => { current = false; };
  }, [needsOpener, otherId]);

  async function block() {
    if (!chat) return;
    const ok = await confirm(`Block ${chat.other.name}?`,
      'They will no longer see you or be able to message you. This doesn’t count toward the introductions you can end.', 'Block', true);
    if (!ok) return;
    try {
      await api.block(chat.other.id, false);
      router.dismissTo('/chats');
    } catch (e) {
      notify('Not blocked', e instanceof ApiError ? e.message : 'Please try again.');
    }
  }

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
      <Stack.Screen options={{
        headerTitle: () => (
          <View style={styles.person}>
            <Avatar person={chat.other} size={36} />
            <Text style={styles.personName} accessibilityRole="header" numberOfLines={1}>{chat.other.name}</Text>
          </View>
        ),
        headerRight: () => <IconButton icon="ellipsis-horizontal" label={`More options for ${chat.other.name}`} onPress={() => setMenu(true)} />,
      }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
        <FlatList
          ref={list}
          accessibilityLabel="Messages"
          data={chat.messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={styles.messages}
          ListEmptyComponent={chat.can_send ? (
            <View style={styles.start}>
              <Avatar person={chat.other} size={88} />
              <Heading style={{ marginTop: space(3), textAlign: 'center' }}>You both said yes</Heading>
              <Body muted style={{ textAlign: 'center' }}>Say hello to {chat.other.name}. A question is easier to answer than “hi”.</Body>
              {opener ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Use this opener: ${opener}`} onPress={() => setText(opener)}
                  style={({ pressed }) => [styles.opener, pressed && { opacity: 0.8 }]}>
                  <Text style={styles.openerLabel}>Tap to use this opener</Text>
                  <Body>{opener}</Body>
                </Pressable>
              ) : null}
            </View>
          ) : undefined}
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
              {...(Platform.OS === 'web' ? { rows: webRows(text) } : null)}
              onSubmitEditing={send} />
            <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={send}
              style={[styles.send, (!text.trim() || sending) && { opacity: 0.5 }]}>
              <Ionicons name="arrow-up" size={22} color={colors.paper} />
            </Pressable>
          </View>
        ) : (
          <Body muted style={styles.closed}>{chat.unavailable_reason}</Body>
        )}
      </KeyboardAvoidingView>
      <ActionSheet visible={menu} onClose={() => setMenu(false)} title={chat.other.name} actions={[
        ...(chat.can_send ? [{ label: 'View profile', icon: 'person-outline' as const,
          onPress: () => router.push({ pathname: '/match/[id]', params: { id: chat.other.id } }) }] : []),
        { label: 'Block', icon: 'ban-outline', destructive: true, onPress: block, detail: 'They can no longer see or message you' },
        { label: 'Report', icon: 'flag-outline', destructive: true, detail: 'Blocks them and tells our team',
          onPress: () => router.push({ pathname: '/report/[id]', params: { id: chat.other.id, name: chat.other.name } }) },
      ]} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  person: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  personName: { ...type.heading, color: colors.ink },
  start: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(4) },
  opener: { alignSelf: 'stretch', backgroundColor: colors.blush, borderRadius: 16, padding: space(4), marginTop: space(6), gap: space(1) },
  openerLabel: { ...type.label, color: colors.accentText },
  messages: { padding: space(4), gap: space(2), flexGrow: 1, justifyContent: 'flex-end', width: '100%', maxWidth: 640, alignSelf: 'center' },
  bubble: { maxWidth: '80%', borderRadius: 20, paddingHorizontal: space(4), paddingVertical: space(2) },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.brand, borderBottomRightRadius: 6 },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderBottomLeftRadius: 6 },
  text: { fontFamily: fonts.body, fontSize: 16, lineHeight: 22, color: colors.ink },
  time: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: 2, alignSelf: 'flex-end' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: space(2), padding: space(3), borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.paper },
  input: { flex: 1, fontFamily: fonts.body, fontSize: 16, color: colors.ink, maxHeight: 120, minHeight: 44, borderRadius: 22, borderWidth: 1.5, borderColor: colors.line, paddingHorizontal: space(4), paddingVertical: space(2) },
  send: { backgroundColor: colors.pinkDeep, borderRadius: 22, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  closed: { textAlign: 'center', padding: space(5), fontSize: 14 },
});

/** Browsers don't grow a text box by themselves, as phones do: estimate the lines, up to four. */
function webRows(text: string) {
  return Math.min(4, text.split('\n').reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / 30)), 0));
}

/** Add a message once, in time order. */
function addMessage(messages: Message[], message: Message): Message[] {
  if (messages.some((m) => m.id === message.id)) return messages;
  return [...messages, message].sort((a, b) => a.sent_at.localeCompare(b.sent_at) || a.id.localeCompare(b.id));
}
