import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';

import { Body, Button, Chip, ErrorText, Eyebrow, Field, Row, Screen, Title } from '../components/ui';
import { useAuth, type Channel } from '../lib/auth';
import { colors, space } from '../lib/theme';

export default function SignIn() {
  const { usesSupabase, sendCode, verifyCode, devSignIn } = useAuth();
  const [channel, setChannel] = useState<Channel>('email');
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const done = () => router.replace('/');

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <View style={styles.hero}>
          <Image source={require('../../assets/icon.png')} style={styles.logo} accessibilityLabel="HardLaunch" />
          <Eyebrow>Dating with intent</Eyebrow>
          <Title>Meet the partner you want to grow with.</Title>
          <Body muted>For thoughtful people who want something real, not a hook-up. Up to three
            introductions a week, each chosen for shared goals and values, and each one explained.</Body>
          <View style={styles.points}>
            {([['calendar-outline', 'Up to three introductions a week, no swiping'],
               ['sparkles-outline', 'Matched on goals, values and how you want to live'],
               ['shield-checkmark-outline', 'Photo verification, and a team that reviews every report']] as const).map(([icon, text]) => (
              <Row key={text}><Ionicons name={icon} size={20} color={colors.accentText} /><Body style={{ flex: 1 }}>{text}</Body></Row>
            ))}
          </View>
        </View>

        {usesSupabase ? (
          <View>
            <Row style={{ marginBottom: space(4) }}>
              <Chip label="Email" selected={channel === 'email'} onPress={() => { setChannel('email'); setSent(false); }} />
              <Chip label="Phone" selected={channel === 'phone'} onPress={() => { setChannel('phone'); setSent(false); }} />
            </Row>
            <Field
              label={channel === 'email' ? 'Email address' : 'Mobile number'}
              hint={channel === 'phone' ? 'Include your country code, for example +61 4…' : undefined}
              value={address}
              onChangeText={setAddress}
              autoCapitalize="none"
              autoComplete={channel === 'email' ? 'email' : 'tel'}
              keyboardType={channel === 'email' ? 'email-address' : 'phone-pad'}
              editable={!sent} />
            {sent && (
              <Field label="6-digit code" value={code} onChangeText={setCode} keyboardType="number-pad"
                autoComplete="one-time-code" maxLength={6} hint={`We sent it to ${address}.`} />
            )}
            <ErrorText>{error}</ErrorText>
            {!sent
              ? <Button label="Send my code" busy={busy} disabled={!address.trim()}
                  onPress={() => run(async () => { await sendCode(channel, address.trim()); setSent(true); })} />
              : <>
                  <Button label="Sign in" busy={busy} disabled={code.trim().length < 6}
                    onPress={() => run(async () => { await verifyCode(channel, address.trim(), code.trim()); done(); })} />
                  <Button kind="quiet" label="Use a different address" onPress={() => { setSent(false); setCode(''); }} />
                </>}
            <Body muted style={styles.small}>By continuing you confirm you are 18 or older and agree to the
              Terms and Privacy Policy.</Body>
          </View>
        ) : (
          <View>
            <View style={styles.devNote}>
              <Body muted style={styles.small}>Development sign-in: each name is a separate test account
                (try demo-zara or demo-ethan).</Body>
            </View>
            <Field label="Test account name" value={address} onChangeText={setAddress} autoCapitalize="none"
              placeholder="e.g. demo-zara" />
            <ErrorText>{error}</ErrorText>
            <Button label="Continue" busy={busy} disabled={!address.trim()}
              onPress={() => run(async () => { await devSignIn(address.trim()); done(); })} />
          </View>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  hero: { marginTop: space(6), marginBottom: space(8) },
  points: { marginTop: space(5), gap: space(3) },
  logo: { width: 72, height: 72, borderRadius: 18, marginBottom: space(5) },
  small: { fontSize: 13, marginTop: space(4) },
  devNote: { marginBottom: space(3) },
});
