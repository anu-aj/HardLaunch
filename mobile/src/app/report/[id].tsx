import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, View } from 'react-native';

import { Body, Button, Card, ChoiceCard, ErrorText, Field, FieldLabel, Heading, Screen, Title } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { notify } from '../../lib/confirm';
import { colors, space } from '../../lib/theme';
import type { ReportReason } from '../../lib/types';

const REASONS: [ReportReason, string][] = [
  ['fake', 'Fake profile or not who they say'],
  ['harassment', 'Harassment, threats or hate'],
  ['sexual', 'Unwanted sexual messages or photos'],
  ['scam', 'Scam, spam or asking for money'],
  ['underage', 'May be under 18'],
  ['offline', 'Something happened when we met'],
  ['other', 'Something else'],
];

/** Report someone. Reporting always blocks them too, and never uses an unmatch. */
export default function Report() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const person = name || 'this person';
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send() {
    if (!reason) return;
    setBusy(true);
    setError('');
    try {
      await api.block(id, true, reason, details.trim());
      notify('Thank you for telling us', `${person} can no longer see or message you. Our team will review your report, usually within a day.`);
      router.dismissTo('/introductions');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Your report was not sent. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen top={false} footer={
      <Button kind="danger" label="Block and report" disabled={!reason} busy={busy} onPress={send} style={{ flex: 1 }} />
    }>
      <Title>Report {person}</Title>
      <Body muted>They won’t know you reported them. They’ll be blocked straight away, and our team will see your
        report and your chat with them.</Body>

      {reason === 'offline' || reason === 'underage' ? (
        <Card style={{ marginTop: space(4), backgroundColor: colors.blush, borderColor: colors.blush }}>
          <Heading>If you’re in danger, call 000</Heading>
          <Body>For support after something happened, 1800RESPECT is free and confidential, 24 hours a day.</Body>
          <Button kind="secondary" label="Call 1800 737 732" onPress={() => Linking.openURL('tel:1800737732')} style={{ marginTop: space(3) }} />
        </Card>
      ) : null}

      <View style={{ marginTop: space(6) }}><FieldLabel>What happened?</FieldLabel></View>
      <View accessibilityRole="radiogroup">
        {REASONS.map(([value, label]) => (
          <ChoiceCard key={value} title={label} selected={reason === value} onPress={() => setReason(value)} />
        ))}
      </View>

      <Field label="Anything else we should know? (optional)" value={details} onChangeText={setDetails}
        multiline maxLength={1000} placeholder="What they said or did, and when" style={{ minHeight: 100, textAlignVertical: 'top' }}
        hint={`${details.length}/1000`} />

      <ErrorText>{error}</ErrorText>
      <Body muted style={{ fontSize: 13, marginTop: space(3), color: colors.muted }}>
        False reports may lead to action on your own account.
      </Body>
    </Screen>
  );
}
