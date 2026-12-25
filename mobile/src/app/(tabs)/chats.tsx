import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, Body, Card, ErrorText, Eyebrow, Heading, Loading, Row, Title } from '../../components/ui';
import { api } from '../../lib/api';
import { useLiveEvents, useRealtime } from '../../lib/realtime';
import { useSession } from '../../lib/session';
import { colors, fonts, radius, space } from '../../lib/theme';
import { useLoad } from '../../lib/useLoad';

export default function Chats() {
  const { me } = useSession();
  const { data, error, refreshing, reload } = useLoad(api.conversations);
  const { unread } = useRealtime();
  useLiveEvents(() => reload());
  const sorted = [...(data ?? [])].sort((a, b) =>
    (b.messages.at(-1)?.sent_at ?? '').localeCompare(a.messages.at(-1)?.sent_at ?? ''));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => reload(true)} tintColor={colors.brand2} />}>
        <Eyebrow>Chats</Eyebrow>
        <Title>Say hello.</Title>
        <ErrorText>{error}</ErrorText>
        {!data && !error && <View style={{ height: 200 }}><Loading /></View>}
        {data && data.length === 0 && (
          <Card style={{ marginTop: space(4) }}>
            <Heading>No chats yet</Heading>
            <Body muted>Chat opens when you and an introduction both choose “I’d like to meet”.</Body>
          </Card>
        )}
        {sorted.map((chat) => {
          const last = chat.messages.at(-1);
          return (
            <Pressable key={chat.id} accessibilityRole="button" accessibilityLabel={`Chat with ${chat.other.name}`}
              onPress={() => router.push({ pathname: '/chat/[id]', params: { id: chat.id } })}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}>
              <Row>
                <Avatar person={chat.other} size={52} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{chat.other.name}{unread.has(chat.id) ? <Text style={styles.dot}>  ●</Text> : null}</Text>
                  <Body muted={!unread.has(chat.id)} style={{ fontSize: 14 }}>
                    {last ? `${last.sender_id === me?.profile.id ? 'You: ' : ''}${last.text}` : 'Say hello'}
                  </Body>
                </View>
                {!chat.can_send && <Text style={styles.ended}>Ended</Text>}
              </Row>
            </Pressable>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space(5), paddingBottom: space(10), width: '100%', maxWidth: 640, alignSelf: 'center' },
  row: { backgroundColor: colors.paper, borderRadius: 20, padding: space(4), borderWidth: 1, borderColor: colors.line, marginTop: space(3) },
  name: { fontFamily: fonts.display, fontSize: 18, color: colors.ink },
  dot: { color: colors.pinkDeep, fontSize: 12 },
  ended: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, backgroundColor: colors.cream, borderRadius: radius.pill, paddingHorizontal: space(2), paddingVertical: 2, overflow: 'hidden' },
});
