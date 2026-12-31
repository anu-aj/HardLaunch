/**
 * One introduction. Faces and reasons first; the decision ("I'd like to meet")
 * stays at the bottom of the screen within thumb reach; ending or reporting sits
 * in the ⋯ menu, one tap away but never in the way.
 */

import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  ActionSheet, Body, Button, Card, ErrorText, Heading, IconButton, Loading, Pill, Portrait, Row, Screen, VerifiedBadge,
} from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { confirm, notify } from '../../lib/confirm';
import { useLiveEvents } from '../../lib/realtime';
import { useSession } from '../../lib/session';
import { colors, fonts, space, type } from '../../lib/theme';
import { dropLabel, timeLeft } from '../../lib/time';
import type { MatchesView } from '../../lib/types';
import { useLoad } from '../../lib/useLoad';

export default function MatchDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { config } = useSession();
  const { data, setData, error, reload } = useLoad(api.matches);
  useLiveEvents((event) => { if (event.type !== 'message') reload(); });
  const [busy, setBusy] = useState('');
  const [menu, setMenu] = useState(false);
  const match = data?.matches.find((m) => m.profile.id === id);

  async function act(name: string, action: () => Promise<MatchesView | void>) {
    setBusy(name);
    try {
      const result = await action();
      if (result) setData(result);
    } catch (e) {
      notify('Not done', e instanceof ApiError ? e.message : 'Please try again.');
    } finally {
      setBusy('');
    }
  }

  if (error) return <Screen top={false}><ErrorText>{error}</ErrorText></Screen>;
  if (!data) return <Loading />;
  if (!match) {
    return (
      <Screen top={false} footer={<Button label="Back to this week" onPress={() => router.replace('/introductions')} style={{ flex: 1 }} />}>
        <Stack.Screen options={{ title: '' }} />
        <Heading>This introduction has ended</Heading>
        <Body muted>It may have faded, or one of you ended it.</Body>
      </Screen>
    );
  }
  const person = match.profile;
  const policy = data.unmatch_policy;

  const openChat = () => act('chat', async () => {
    const chat = await api.startConversation(person.id);
    router.push({ pathname: '/chat/[id]', params: { id: chat.id } });
  });

  const unmatch = () => act('unmatch', async () => {
    const ok = await confirm(`End your introduction to ${person.name}?`,
      `This ends it for good and you can end ${policy.limit} in any ${policy.window_hours} hours (${policy.remaining} left).`
        + (data.next_drop_at ? ` The place refills ${dropLabel(data.next_drop_at)}.` : ''),
      'End introduction', true);
    if (!ok) return;
    const result = await api.unmatch(person.id);
    router.back();
    return result;
  });

  const block = () => act('block', async () => {
    const ok = await confirm(`Block ${person.name}?`,
      'They will no longer see you or be able to message you. This doesn’t count toward the introductions you can end.', 'Block', true);
    if (!ok) return;
    const result = await api.block(person.id, false);
    router.back();
    return result;
  });

  const footer = match.meet_status === 'mutual'
    ? <Button label={`Message ${person.name}`} busy={busy === 'chat'} kind="forward" onPress={openChat} style={{ flex: 1 }} />
    : match.meet_status === 'waiting'
      ? (
        <View style={styles.waiting} accessible accessibilityLiveRegion="polite">
          <Ionicons name="checkmark-circle" size={22} color={colors.brand2} />
          <Body style={{ flex: 1, ...type.small }}>You said you’d like to meet. Chat opens if {person.name} says yes too.</Body>
        </View>
      )
      : (
        <View style={styles.decide}>
          <Button label="I’d like to meet" busy={busy === 'meet'} kind="forward" onPress={() => act('meet', () => api.meet(person.id))} />
          <Text style={styles.private}>{person.name} only finds out if they say yes too.</Text>
        </View>
      );

  return (
    <Screen top={false} footer={footer}>
      <Stack.Screen options={{
        title: '',
        headerRight: () => <IconButton icon="ellipsis-horizontal" label={`More options for ${person.name}`} onPress={() => setMenu(true)} />,
      }} />

      <Portrait person={person} height={person.photo ? 340 : 200}>
        {match.expires_at ? (
          <Pill tone="dark" icon="time-outline" style={styles.fade}
            label={match.expires_reason === 'hello' ? `Say hello within ${timeLeft(match.expires_at)}` : `Fades in ${timeLeft(match.expires_at)} unless you both say yes`} />
        ) : null}
      </Portrait>

      <View style={styles.header}>
        <Row style={{ gap: 0 }}>
          <Text style={styles.name} accessibilityRole="header">{person.name}, {person.age}</Text>
          {person.verified ? <VerifiedBadge size={22} /> : null}
        </Row>
        <Body muted>{[person.pronouns, person.city].filter(Boolean).join(' · ')}</Body>
        {[person.role, person.company].some(Boolean) && (
          <Row style={{ gap: space(1), marginTop: space(1) }}>
            <Ionicons name="briefcase-outline" size={16} color={colors.muted} />
            <Body muted style={type.small}>{[person.role, person.company].filter(Boolean).join(' at ')}</Body>
          </Row>
        )}
      </View>

      <Card>
        <Row style={{ justifyContent: 'space-between', marginBottom: space(3) }}>
          <Text style={styles.section}>Why you were introduced</Text>
          {match.score !== null ? <Pill label={`${match.score}/100`} /> : null}
        </Row>
        <Heading>{match.score_label}</Heading>
        {match.reasons.map((reason) => (
          <View key={reason.title} style={styles.reason}>
            <Ionicons name="sparkles" size={16} color={colors.brand2} style={{ marginTop: 4 }} />
            <View style={{ flex: 1 }}>
              <Text style={styles.reasonTitle}>{reason.title}</Text>
              <Body muted>{reason.text}</Body>
            </View>
          </View>
        ))}
        <View style={styles.reason}>
          <Ionicons name="compass-outline" size={16} color={colors.accentText} style={{ marginTop: 4 }} />
          <View style={{ flex: 1 }}>
            <Text style={styles.reasonTitle}>{match.explore.title}</Text>
            <Body muted>{match.explore.text}</Body>
          </View>
        </View>
      </Card>

      {person.building_toward ? (
        <Card>
          <Text style={styles.section}>{config?.prompts[person.prompt] ?? 'In their words'}</Text>
          <Text style={styles.quote}>{person.building_toward}</Text>
        </Card>
      ) : null}

      {person.interests.length > 0 && (
        <Card>
          <Text style={styles.section}>Interests</Text>
          <View style={styles.wrap}>
            {person.interests.map((interest) => (
              <Pill key={interest} label={match.shared_interests.includes(interest) ? `${interest} · shared` : interest}
                tone={match.shared_interests.includes(interest) ? 'pink' : 'brand'}
                icon={match.shared_interests.includes(interest) ? 'heart' : undefined} />
            ))}
          </View>
        </Card>
      )}

      <View style={styles.icebreaker}>
        <Text style={[styles.section, { color: colors.accentText }]}>Conversation starter</Text>
        <Body>{match.icebreaker}</Body>
      </View>

      <ActionSheet visible={menu} onClose={() => setMenu(false)} title={person.name} actions={[
        ...(policy.remaining > 0
          ? [{ label: 'End introduction', icon: 'close-circle-outline' as const, onPress: unmatch,
              detail: `Can’t be undone · ${policy.remaining} of ${policy.limit} left for now` }]
          : [{ label: 'You can’t end another one yet', icon: 'hourglass-outline' as const, onPress: () => undefined,
              detail: 'Real connections take time. Blocking is always available.' }]),
        { label: 'Block', icon: 'ban-outline', onPress: block, destructive: true, detail: 'They can no longer see or message you' },
        { label: 'Report', icon: 'flag-outline', destructive: true, detail: 'Blocks them and tells our team',
          onPress: () => router.push({ pathname: '/report/[id]', params: { id: person.id, name: person.name } }) },
      ]} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { marginTop: space(4), marginBottom: space(4) },
  name: { ...type.title, color: colors.ink },
  fade: { position: 'absolute', left: space(3), top: space(3) },
  decide: { flex: 1, gap: space(2) },
  private: { ...type.small, color: colors.muted, textAlign: 'center' },
  section: { ...type.label, color: colors.muted, textTransform: 'uppercase' },
  reason: { flexDirection: 'row', gap: space(2), marginTop: space(3) },
  reasonTitle: { ...type.body, fontFamily: fonts.bold, color: colors.ink },
  quote: { ...type.heading, fontSize: 19, color: colors.ink, marginTop: space(2) },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginTop: space(3) },
  icebreaker: { backgroundColor: colors.blush, borderRadius: 16, padding: space(4), gap: space(2) },
  waiting: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 52 },
});
