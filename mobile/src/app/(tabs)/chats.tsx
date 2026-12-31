/**
 * Chats. Mutual matches nobody has written to yet sit in a row at the top, so
 * "say hello" is never buried; conversations follow, newest first, unread in bold.
 */

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, Body, Card, ErrorText, Heading, Loading, Row, Title } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { notify } from '../../lib/confirm';
import { timeLeft } from '../../lib/time';
import { useLiveEvents, useRealtime } from '../../lib/realtime';
import { useSession } from '../../lib/session';
import { colors, fonts, radius, space, type } from '../../lib/theme';
import { useLoad } from '../../lib/useLoad';

function when(iso?: string) {
  if (!iso) return '';
  const date = new Date(iso);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (today.getTime() - date.getTime() < 6 * 86_400_000) return date.toLocaleDateString(undefined, { weekday: 'short' });
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export default function Chats() {
  const { me } = useSession();
  const { data, error, refreshing, reload } = useLoad(api.conversations);
  const matches = useLoad(api.matches);
  const { unread } = useRealtime();
  useLiveEvents(() => { reload(); matches.reload(); });

  const talking = new Set((data ?? []).filter((c) => c.messages.length > 0).map((c) => c.other.id));
  const waiting = (matches.data?.matches ?? []).filter((m) => m.meet_status === 'mutual' && !talking.has(m.profile.id));
  const sorted = [...(data ?? [])].filter((c) => c.messages.length > 0).sort((a, b) =>
    (b.messages.at(-1)?.sent_at ?? '').localeCompare(a.messages.at(-1)?.sent_at ?? ''));

  async function sayHello(personId: string) {
    try {
      const chat = await api.startConversation(personId);
      router.push({ pathname: '/chat/[id]', params: { id: chat.id } });
    } catch (e) {
      notify('Chat not opened', e instanceof ApiError ? e.message : 'Please try again.');
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { reload(true); matches.reload(true); }} tintColor={colors.brand2} />}>
        <Title>Chats</Title>
        <ErrorText>{error}</ErrorText>
        {!data && !error && <View style={{ height: 200 }}><Loading /></View>}

        {waiting.length > 0 && (
          <View style={{ marginBottom: space(6) }}>
            <Text style={styles.section}>Say hello</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(4) }}>
              {waiting.map((m) => (
                <Pressable key={m.profile.id} accessibilityRole="button" accessibilityLabel={`Say hello to ${m.profile.name}`}
                  onPress={() => sayHello(m.profile.id)} style={styles.newMatch}>
                  <View style={styles.ring}><Avatar person={m.profile} size={64} /></View>
                  <Text style={styles.newName} numberOfLines={1}>{m.profile.name}</Text>
                  {m.expires_at ? <Text style={styles.left}>{timeLeft(m.expires_at)} left</Text> : null}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        {data && sorted.length === 0 && waiting.length === 0 && (
          <Card style={{ alignItems: 'center', paddingVertical: space(8) }}>
            <Ionicons name="chatbubbles-outline" size={36} color={colors.brand2} />
            <Heading style={{ marginTop: space(3) }}>No chats yet</Heading>
            <Body muted style={{ textAlign: 'center' }}>Chat opens when you and an introduction both say “I’d like to meet”.</Body>
          </Card>
        )}

        {sorted.length > 0 && <Text style={styles.section}>Messages</Text>}
        <View style={sorted.length ? styles.list : null}>
          {sorted.map((chat, i) => {
            const last = chat.messages.at(-1);
            const isUnread = unread.has(chat.id);
            return (
              <Pressable key={chat.id} accessibilityRole="button"
                accessibilityLabel={`Chat with ${chat.other.name}${isUnread ? ', unread' : ''}${!chat.can_send ? ', ended' : ''}`}
                onPress={() => router.push({ pathname: '/chat/[id]', params: { id: chat.id } })}
                style={({ pressed }) => [styles.row, i < sorted.length - 1 && styles.divider, pressed && { backgroundColor: colors.cream }]}>
                <Avatar person={chat.other} size={52} />
                <View style={{ flex: 1 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={[styles.name, isUnread && { fontFamily: fonts.bold }]} numberOfLines={1}>{chat.other.name}</Text>
                    <Text style={[styles.time, isUnread && { color: colors.accentText, fontFamily: fonts.bold }]}>{when(last?.sent_at)}</Text>
                  </Row>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={[styles.preview, isUnread && { color: colors.ink, fontFamily: fonts.bold }]} numberOfLines={1}>
                      {!chat.can_send ? 'This chat has ended' : `${last?.sender_id === me?.profile.id ? 'You: ' : ''}${last?.text ?? ''}`}
                    </Text>
                    {isUnread ? <View style={styles.dot} /> : null}
                  </Row>
                </View>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space(5), paddingBottom: space(10), width: '100%', maxWidth: 640, alignSelf: 'center' },
  section: { ...type.label, color: colors.muted, textTransform: 'uppercase', marginBottom: space(3) },
  left: { ...type.label, color: colors.accentText, letterSpacing: 0 },
  newMatch: { alignItems: 'center', width: 84 },
  ring: { borderRadius: 40, padding: 3, borderWidth: 2.5, borderColor: colors.pinkDeep },
  newName: { ...type.small, fontFamily: fonts.bold, color: colors.ink, marginTop: space(1) },
  list: { backgroundColor: colors.paper, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(4) },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  name: { ...type.body, fontFamily: fonts.bold, color: colors.ink, flex: 1 },
  time: { ...type.small, color: colors.muted },
  preview: { ...type.small, color: colors.muted, flex: 1 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.pinkDeep, marginLeft: space(2) },
});
