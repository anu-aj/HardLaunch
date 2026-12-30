import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, Body, Button, Card, ErrorText, Eyebrow, Heading, Loading, Row, Title, VerifiedBadge } from '../../components/ui';
import { useSession } from '../../lib/session';
import { api } from '../../lib/api';
import { dismissPushPrompt, pushPrompt, registerForPush } from '../../lib/notifications';
import { useLiveEvents } from '../../lib/realtime';
import { colors, fonts, radius, space } from '../../lib/theme';
import type { Match } from '../../lib/types';
import { dropLabel, fadeNote } from '../../lib/time';
import { useLoad } from '../../lib/useLoad';

export function meetLabel(match: Match) {
  if (match.meet_status === 'mutual') return 'You both want to meet';
  if (match.meet_status === 'waiting') return "You said you'd like to meet";
  return 'New introduction';
}

function nextUnmatch(at: string | null) {
  if (!at) return '';
  return new Date(at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

export default function Introductions() {
  const { me } = useSession();
  const { data, error, refreshing, reload } = useLoad(api.matches);
  const [askPush, setAskPush] = useState(false);
  useLiveEvents((event) => { if (event.type !== 'message') reload(); });
  useEffect(() => { pushPrompt().then((p) => setAskPush(p === 'ask')); }, []);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => reload(true)} tintColor={colors.brand2} />}>
        <Eyebrow>Your introductions</Eyebrow>
        <Title>Up to three, chosen with care.</Title>
        {data?.next_drop_at ? (
          <Body muted>New introductions arrive each week. Next: <Text style={{ fontWeight: '700', color: colors.brand }}>{dropLabel(data.next_drop_at)}</Text>.</Body>
        ) : null}
        {me?.restricted ? (
          <Card style={{ marginTop: space(4) }}>
            <Heading>Your account is paused</Heading>
            <Body muted>{me.restricted}</Body>
            {me.notice ? <Body style={{ marginTop: space(2) }}>{me.notice}</Body> : null}
            <Body muted style={{ marginTop: space(2), fontSize: 13 }}>You can still see your profile, sign out or delete your account from the You tab.</Body>
          </Card>
        ) : <ErrorText>{error}</ErrorText>}
        {askPush && data && (
          <Card style={{ marginTop: space(4), backgroundColor: colors.lilac, borderColor: colors.lilac }}>
            <Heading>Know when it’s mutual</Heading>
            <Body muted>Get a notification when someone you’d like to meet says yes too, or sends you a message.
              We never show message text on your lock screen.</Body>
            <Row style={{ marginTop: space(4), flexWrap: 'wrap' }}>
              <Button label="Turn on notifications" style={{ flexGrow: 1 }} onPress={async () => {
                setAskPush(false);
                await registerForPush(true).catch(() => false);
                await dismissPushPrompt();
              }} />
              <Button kind="quiet" label="Not now" onPress={() => { setAskPush(false); dismissPushPrompt(); }} />
            </Row>
          </Card>
        )}
        {!data && !error && <View style={{ height: 200 }}><Loading /></View>}
        {data && data.matches.length === 0 && (
          <Card style={{ marginTop: space(4) }}>
            <Heading>No introductions yet</Heading>
            <Body muted>We only introduce people who share your intention, live in your city and fit each other’s
              preferences, and we never widen your preferences to fill the space. New people join every day.
              {data.next_drop_at ? ` Your next introductions arrive ${dropLabel(data.next_drop_at)}.` : ''}</Body>
            <Button kind="secondary" label="Check again" onPress={() => reload(true)} style={{ marginTop: space(4) }} />
          </Card>
        )}
        {data?.matches.map((match) => (
          <Pressable key={match.profile.id} accessibilityRole="button" accessibilityLabel={`Open introduction to ${match.profile.name}`}
            onPress={() => router.push({ pathname: '/match/[id]', params: { id: match.profile.id } })}
            style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}>
            <Row>
              <Avatar person={match.profile} size={68} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.status, match.meet_status === 'mutual' && { color: colors.success }]}>{meetLabel(match)}</Text>
                <Row style={{ alignItems: 'center', gap: 0 }}>
                  <Heading style={{ marginBottom: 0 }}>{match.profile.name}, {match.profile.age}</Heading>
                  {match.profile.verified ? <VerifiedBadge /> : null}
                </Row>
                <Body muted>{[match.profile.pronouns, match.profile.city].filter(Boolean).join(' · ')}</Body>
              </View>
            </Row>
            <Text style={styles.label}>{match.score_label}</Text>
            {match.reasons.slice(0, 2).map((reason) => (
              <Body key={reason.title} style={{ marginTop: space(1) }}><Text style={{ fontWeight: '700' }}>{reason.title}. </Text>{reason.text}</Body>
            ))}
            <View style={styles.icebreaker}>
              <Text style={styles.iceTitle}>Icebreaker</Text>
              <Body>{match.icebreaker}</Body>
            </View>
            {match.expires_at ? (
              <Text style={styles.fade}>{fadeNote(match.expires_at, match.expires_reason, match.profile.name)}</Text>
            ) : null}
          </Pressable>
        ))}
        {data && (
          <Body muted style={styles.policy}>
            {data.unmatch_policy.remaining} of {data.unmatch_policy.limit} unmatches left in any {data.unmatch_policy.window_hours} hours
            {data.unmatch_policy.next_available_at ? `. Next one returns ${nextUnmatch(data.unmatch_policy.next_available_at)}` : ''}.
            Blocking is always free.
          </Body>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space(5), paddingBottom: space(10), width: '100%', maxWidth: 640, alignSelf: 'center' },
  card: { backgroundColor: colors.paper, borderRadius: radius.card, padding: space(5), borderWidth: 1, borderColor: colors.line, marginTop: space(4) },
  status: { fontFamily: fonts.body, fontSize: 13, fontWeight: '700', color: colors.accentText, marginBottom: 2 },
  label: { alignSelf: 'flex-start', marginTop: space(4), marginBottom: space(2), fontFamily: fonts.body, fontWeight: '700', fontSize: 14, color: colors.brand, backgroundColor: colors.lilac, borderRadius: radius.pill, paddingHorizontal: space(3), paddingVertical: space(1), overflow: 'hidden' },
  icebreaker: { marginTop: space(4), backgroundColor: colors.blush, borderRadius: 16, padding: space(4) },
  iceTitle: { fontFamily: fonts.body, fontSize: 13, fontWeight: '700', color: colors.accentText, marginBottom: 2 },
  policy: { fontSize: 13, marginTop: space(6), textAlign: 'center' },
  fade: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, marginTop: space(3) },
});
