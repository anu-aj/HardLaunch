/**
 * Home: this week's introductions. Up to three, each a large card with the one
 * reason that matters most, its status and how long it has left. Empty places
 * say when the next introductions arrive, so a quiet week feels intended.
 */

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Body, Button, Card, ErrorText, Heading, Loading, Pill, Portrait, Row, Title, VerifiedBadge } from '../../components/ui';
import { api } from '../../lib/api';
import { dismissPushPrompt, pushPrompt, registerForPush } from '../../lib/notifications';
import { useLiveEvents } from '../../lib/realtime';
import { useSession } from '../../lib/session';
import { colors, radius, space, type } from '../../lib/theme';
import { dropLabel, timeLeft } from '../../lib/time';
import type { Match } from '../../lib/types';
import { useLoad } from '../../lib/useLoad';

const SLOTS = 3;

export function meetLabel(match: Match) {
  if (match.meet_status === 'mutual') return 'It’s mutual';
  if (match.meet_status === 'waiting') return 'You said yes';
  return 'New';
}

function deadline(match: Match) {
  if (!match.expires_at) return null;
  return match.expires_reason === 'hello' ? `Say hello within ${timeLeft(match.expires_at)}` : `${timeLeft(match.expires_at)} left`;
}

export default function Introductions() {
  const { me } = useSession();
  const { data, error, refreshing, reload } = useLoad(api.matches);
  const [askPush, setAskPush] = useState(false);
  useLiveEvents((event) => { if (event.type !== 'message') reload(); });
  useEffect(() => { pushPrompt().then((p) => setAskPush(p === 'ask')); }, []);

  const matches = data?.matches ?? [];
  const empty = Math.max(0, SLOTS - matches.length);
  const next = data?.next_drop_at ? dropLabel(data.next_drop_at) : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => reload(true)} tintColor={colors.brand2} />}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: space(2) }}>
          <Title style={{ marginBottom: 0 }}>This week</Title>
          {data ? <Text style={styles.count} accessibilityLabel={`${matches.length} of ${SLOTS} introductions`}>{matches.length} of {SLOTS}</Text> : null}
        </Row>
        {next ? <Pill icon="calendar-outline" label={`Next introductions ${next}`} style={{ marginBottom: space(5) }} /> : null}

        {me?.restricted ? (
          <Card>
            <Heading>Your account is paused</Heading>
            <Body muted>{me.restricted}</Body>
            {me.notice ? <Body style={{ marginTop: space(2) }}>{me.notice}</Body> : null}
            <Body muted style={{ marginTop: space(2), ...type.small }}>You can still see your profile, sign out or delete your account from the You tab.</Body>
          </Card>
        ) : <ErrorText>{error}</ErrorText>}

        {!data && !error && <View style={{ height: 240 }}><Loading /></View>}

        {matches.map((match) => {
          const left = deadline(match);
          const person = match.profile;
          return (
            <Pressable key={person.id} accessibilityRole="button"
              accessibilityLabel={`Open introduction to ${person.name}`}
              accessibilityHint={`${meetLabel(match)}. ${match.score_label}.${left ? ` ${left}.` : ''}`}
              onPress={() => router.push({ pathname: '/match/[id]', params: { id: person.id } })}
              style={({ pressed }) => [styles.card, pressed && { transform: [{ scale: 0.99 }], opacity: 0.95 }]}>
              <Portrait person={person} height={200} radius={0}>
                <Row style={styles.overlay}>
                  <Pill label={meetLabel(match)} tone={match.meet_status === 'mutual' ? 'pink' : 'plain'}
                    icon={match.meet_status === 'mutual' ? 'heart' : match.meet_status === 'waiting' ? 'checkmark' : 'sparkles-outline'} />
                  {left ? <Pill label={left} icon="time-outline" tone="dark" /> : null}
                </Row>
              </Portrait>
              <View style={styles.cardBody}>
                <Row style={{ gap: 0 }}>
                  <Text style={styles.name}>{person.name}, {person.age}</Text>
                  {person.verified ? <VerifiedBadge size={20} /> : null}
                </Row>
                <Body muted style={type.small}>{[person.pronouns, person.city, person.role].filter(Boolean).join(' · ')}</Body>
                <View style={styles.reason}>
                  <Ionicons name="sparkles" size={16} color={colors.brand2} style={{ marginTop: 3 }} />
                  <Body style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '700' }}>{match.score_label}. </Text>
                    {match.reasons[0]?.title ?? match.explore.title}
                  </Body>
                </View>
                {match.meet_status === 'mutual' ? (
                  <Row style={styles.cta}><Text style={styles.ctaText}>Say hello</Text><Ionicons name="arrow-forward" size={18} color={colors.brand2} /></Row>
                ) : (
                  <Row style={styles.cta}><Text style={styles.ctaText}>See why you were introduced</Text><Ionicons name="arrow-forward" size={18} color={colors.brand2} /></Row>
                )}
              </View>
            </Pressable>
          );
        })}

        {data && !me?.restricted && Array.from({ length: empty }, (_, i) => (
          <View key={`empty-${i}`} style={styles.empty} accessible
            accessibilityLabel={`Open place. ${next ? `Next introductions ${next}.` : ''}`}>
            <Ionicons name="hourglass-outline" size={22} color={colors.muted} />
            <View style={{ flex: 1 }}>
              <Text style={styles.emptyTitle}>{matches.length === 0 && i === 0 ? 'No introductions yet' : 'Open place'}</Text>
              <Body muted style={type.small}>
                {matches.length === 0 && i === 0
                  ? 'We only introduce people who truly fit you, and never widen your preferences to fill the space.'
                  : 'Filled with someone who fits'}
                {next ? ` · ${next}` : ''}
              </Body>
            </View>
          </View>
        ))}

        {askPush && data && (
          <Card style={styles.push}>
            <Row style={{ alignItems: 'flex-start' }}>
              <Ionicons name="notifications-outline" size={24} color={colors.brand} />
              <View style={{ flex: 1 }}>
                <Heading>Know when it’s mutual</Heading>
                <Body muted>We’ll tell you when someone says yes too, or messages you. Message text never shows on your lock screen.</Body>
              </View>
            </Row>
            <Row style={{ marginTop: space(4) }}>
              <Button kind="quiet" label="Not now" onPress={() => { setAskPush(false); dismissPushPrompt(); }} style={{ flex: 1 }} />
              <Button label="Turn on" style={{ flex: 1 }} onPress={async () => {
                setAskPush(false);
                await registerForPush(true).catch(() => false);
                await dismissPushPrompt();
              }} />
            </Row>
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  content: { padding: space(5), paddingBottom: space(10), width: '100%', maxWidth: 640, alignSelf: 'center' },
  count: { ...type.label, color: colors.muted, marginBottom: 6 },
  card: { backgroundColor: colors.paper, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, marginBottom: space(4), overflow: 'hidden' },
  overlay: { position: 'absolute', top: space(3), left: space(3), right: space(3), justifyContent: 'space-between' },
  cardBody: { padding: space(4) },
  name: { ...type.title, fontSize: 24, lineHeight: 30, color: colors.ink },
  reason: { flexDirection: 'row', gap: space(2), marginTop: space(3), backgroundColor: colors.cream, borderRadius: 12, padding: space(3) },
  cta: { marginTop: space(3), gap: space(1) },
  ctaText: { ...type.body, fontWeight: '700', color: colors.brand2 },
  empty: { flexDirection: 'row', alignItems: 'center', gap: space(3), borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.line, borderRadius: radius.card, padding: space(4), marginBottom: space(4) },
  emptyTitle: { ...type.body, fontWeight: '700', color: colors.ink },
  push: { backgroundColor: colors.lilac, borderColor: colors.lilac },
});
