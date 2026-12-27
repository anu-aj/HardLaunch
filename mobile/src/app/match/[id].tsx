import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar, Body, Button, Card, ErrorText, Eyebrow, Heading, Loading, Row, Screen } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { confirm, notify } from '../../lib/confirm';
import { useSession } from '../../lib/session';
import { colors, fonts, radius, space } from '../../lib/theme';
import type { MatchesView } from '../../lib/types';
import { useLiveEvents } from '../../lib/realtime';
import { dropLabel, fadeNote } from '../../lib/time';
import { useLoad } from '../../lib/useLoad';

export default function MatchDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { config } = useSession();
  const { data, setData, error, reload } = useLoad(api.matches);
  useLiveEvents((event) => { if (event.type !== 'message') reload(); });
  const [busy, setBusy] = useState('');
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

  if (error) return <Screen><ErrorText>{error}</ErrorText></Screen>;
  if (!data) return <Loading />;
  if (!match) {
    return (
      <Screen>
        <Heading>This introduction has ended</Heading>
        <Body muted style={{ marginBottom: space(4) }}>It may have been unmatched or blocked.</Body>
        <Button label="Back to introductions" onPress={() => router.replace('/introductions')} />
      </Screen>
    );
  }
  const person = match.profile;

  const openChat = () => act('chat', async () => {
    const chat = await api.startConversation(person.id);
    router.push({ pathname: '/chat/[id]', params: { id: chat.id } });
  });

  const unmatch = () => act('unmatch', async () => {
    const left = data.unmatch_policy.remaining;
    const ok = await confirm(`Unmatch ${person.name}?`,
      `This ends the connection for good. You have ${left} of ${data.unmatch_policy.limit} unmatches left in any ${data.unmatch_policy.window_hours} hours.${data.next_drop_at ? ` Your next introductions arrive ${dropLabel(data.next_drop_at)}.` : ''}`,
      'Unmatch', true);
    if (!ok) return;
    const result = await api.unmatch(person.id);
    router.back();
    return result;
  });

  const block = (report: boolean) => act(report ? 'report' : 'block', async () => {
    const ok = await confirm(report ? `Block and report ${person.name}?` : `Block ${person.name}?`,
      report
        ? 'They will no longer see you, and our team will review the report. This never uses an unmatch.'
        : 'They will no longer see you or be able to message you. This never uses an unmatch.',
      report ? 'Block and report' : 'Block', true);
    if (!ok) return;
    const result = await api.block(person.id, report);
    router.back();
    return result;
  });

  return (
    <Screen>
      <Stack.Screen options={{ title: person.name }} />
      <View style={{ alignItems: 'center', marginBottom: space(5) }}>
        <Avatar person={person} size={132} />
        <Heading style={{ marginTop: space(4), fontSize: 30, lineHeight: 34 }}>{person.name}, {person.age}</Heading>
        <Body muted>{[person.pronouns, person.city].filter(Boolean).join(' · ')}</Body>
        {[person.role, person.company].some(Boolean) && <Body>{[person.role, person.company].filter(Boolean).join(' · ')}</Body>}
        <Text style={styles.label}>{match.score !== null ? `${match.score_label} · ${match.score}/100` : match.score_label}</Text>
      </View>

      {person.building_toward ? (
        <Card>
          <Eyebrow>{config?.prompts[person.prompt] ?? 'In their words'}</Eyebrow>
          <Body>{person.building_toward}</Body>
        </Card>
      ) : null}

      <Card>
        <Eyebrow>Why you were introduced</Eyebrow>
        {match.reasons.map((reason) => (
          <View key={reason.title} style={{ marginBottom: space(3) }}>
            <Text style={styles.reasonTitle}>{reason.title}</Text>
            <Body>{reason.text}</Body>
          </View>
        ))}
        <Text style={styles.reasonTitle}>{match.explore.title}</Text>
        <Body>{match.explore.text}</Body>
      </Card>

      <View style={styles.icebreaker}>
        <Text style={styles.iceTitle}>Icebreaker</Text>
        <Body>{match.icebreaker}</Body>
      </View>

      {match.meet_status === 'mutual' ? (
        <Button label={`Message ${person.name}`} busy={busy === 'chat'} onPress={openChat} />
      ) : match.meet_status === 'waiting' ? (
        <Card style={{ backgroundColor: colors.lilac, borderColor: colors.lilac }}>
          <Body style={{ fontWeight: '700' }}>You said you’d like to meet.</Body>
          <Body muted>Chat opens if {person.name} says yes too. Your answer stays private until then.</Body>
        </Card>
      ) : (
        <>
          <Button label="I'd like to meet" busy={busy === 'meet'} onPress={() => act('meet', () => api.meet(person.id))} />
          <Body muted style={{ fontSize: 13, textAlign: 'center', marginTop: space(2) }}>
            {person.name} only finds out if they say yes too.
          </Body>
        </>
      )}

      {match.expires_at ? (
        <Body muted style={{ fontSize: 13, textAlign: 'center', marginTop: space(3) }}>
          {fadeNote(match.expires_at, match.expires_reason, person.name)}
        </Body>
      ) : null}

      <View style={styles.actions}>
        <Row style={{ gap: space(3) }}>
          <Button kind="secondary" label="Unmatch" busy={busy === 'unmatch'} onPress={unmatch} style={{ flex: 1 }}
            disabled={data.unmatch_policy.remaining === 0} />
          <Button kind="danger" label="Block" busy={busy === 'block'} onPress={() => block(false)} style={{ flex: 1 }} />
        </Row>
        <Button kind="quiet" label="Block and report" busy={busy === 'report'} onPress={() => block(true)} />
        {data.unmatch_policy.remaining === 0 && (
          <Body muted style={{ fontSize: 13, textAlign: 'center' }}>You’ve used your unmatches for now. Real connections take time.</Body>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  label: { marginTop: space(3), fontFamily: fonts.body, fontWeight: '700', fontSize: 14, color: colors.brand, backgroundColor: colors.lilac, borderRadius: radius.pill, paddingHorizontal: space(3), paddingVertical: space(1), overflow: 'hidden' },
  reasonTitle: { fontFamily: fonts.display, fontSize: 17, color: colors.ink, marginBottom: 2 },
  icebreaker: { backgroundColor: colors.blush, borderRadius: 16, padding: space(4), marginBottom: space(5) },
  iceTitle: { fontFamily: fonts.body, fontSize: 13, fontWeight: '700', color: colors.accentText, marginBottom: 2 },
  actions: { marginTop: space(8), gap: space(2), borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space(5) },
});
