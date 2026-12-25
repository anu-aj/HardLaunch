import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { Avatar, Body, Button, Card, Eyebrow, Heading, Row, Screen, Title } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { confirm, notify } from '../../lib/confirm';
import { unregisterPush } from '../../lib/notifications';
import { useSession } from '../../lib/session';
import { colors, fonts, radius, space } from '../../lib/theme';
import { useLoad } from '../../lib/useLoad';

export default function You() {
  const { me, setMe, config } = useSession();
  const { signOut } = useAuth();
  const { data } = useLoad(api.matches);
  const [busy, setBusy] = useState('');
  if (!me) return null;
  const profile = me.profile;
  const wavelength = data?.wavelength;

  async function choosePhoto() {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.9,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    const form = new FormData();
    if (Platform.OS === 'web' && asset.file) {
      form.append('file', asset.file, asset.file.name || 'photo.jpg');
    } else {
      // React Native's FormData takes a file description instead of a Blob.
      form.append('file', { uri: asset.uri, name: asset.fileName ?? 'photo.jpg', type: asset.mimeType ?? 'image/jpeg' } as unknown as Blob);
    }
    setBusy('photo');
    try {
      setMe(await api.uploadPhoto(form));
    } catch (e) {
      notify('Photo not saved', e instanceof ApiError ? e.message : 'Please try another photo.');
    } finally {
      setBusy('');
    }
  }

  async function removePhoto() {
    setBusy('remove');
    try {
      setMe(await api.removePhoto());
    } finally {
      setBusy('');
    }
  }

  async function deleteAccount() {
    const ok = await confirm('Delete your profile?',
      'This permanently removes your profile, photo, quiz answers, matches and every conversation. It cannot be undone.',
      'Delete everything', true);
    if (!ok) return;
    setBusy('delete');
    try {
      await api.deleteMe();  // Also removes this account's devices from notifications.
      await unregisterPush();
      await signOut();
      setMe(null);
      router.replace('/sign-in');
    } catch (e) {
      notify('Not deleted', e instanceof Error ? e.message : 'Please try again.');
      setBusy('');
    }
  }

  return (
    <Screen>
      <Eyebrow>You</Eyebrow>
      <Title>Your profile</Title>
      <Card>
        <Row>
          <Avatar person={profile} size={84} />
          <View style={{ flex: 1 }}>
            <Heading>{profile.name}, {profile.age}</Heading>
            <Body muted>{[profile.pronouns, profile.city].filter(Boolean).join(' · ')}</Body>
            <Text style={styles.tag}>{profile.intention}</Text>
          </View>
        </Row>
        {profile.building_toward ? (
          <View style={{ marginTop: space(4) }}>
            <Eyebrow>{config?.prompts[profile.prompt]}</Eyebrow>
            <Body>{profile.building_toward}</Body>
          </View>
        ) : null}
        <Row style={{ marginTop: space(4), gap: space(2), flexWrap: 'wrap' }}>
          <Button kind="secondary" label={profile.photo ? 'Change photo' : 'Add a photo'} busy={busy === 'photo'} onPress={choosePhoto} style={{ flexGrow: 1 }} />
          {profile.photo ? <Button kind="quiet" label="Use avatar instead" busy={busy === 'remove'} onPress={removePhoto} style={{ flexGrow: 1 }} /> : null}
        </Row>
        <Body muted style={{ fontSize: 13, marginTop: space(2) }}>Location and camera details are removed from every photo.</Body>
      </Card>

      {wavelength && (
        <Card style={{ backgroundColor: colors.brand, borderColor: colors.brand }}>
          <Text style={[styles.light, styles.eyebrow]}>Your wavelength</Text>
          <Text style={[styles.light, styles.big]}>{wavelength.title}</Text>
          <Text style={[styles.light, styles.text]}>{wavelength.text}</Text>
          {wavelength.strengths.map((s) => <Text key={s} style={[styles.light, styles.text]}>• {s}</Text>)}
          <Text style={[styles.light, styles.note]}>{wavelength.note}</Text>
        </Card>
      )}

      <Button label="Edit profile" onPress={() => router.push({ pathname: '/onboarding', params: { edit: '1' } })} />
      <Body muted style={{ fontSize: 13, marginTop: space(2), marginBottom: space(6) }}>
        Your relationship type can change once a month.
      </Body>
      <Button kind="secondary" label="Sign out" onPress={async () => { await unregisterPush(); await signOut(); router.replace('/sign-in'); }} />
      <Button kind="quiet" label="Delete my profile" busy={busy === 'delete'} onPress={deleteAccount} style={{ marginTop: space(4) }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  tag: { alignSelf: 'flex-start', marginTop: space(2), fontFamily: fonts.body, fontWeight: '700', fontSize: 13, color: colors.brand, backgroundColor: colors.lilac, borderRadius: radius.pill, paddingHorizontal: space(3), paddingVertical: 2, overflow: 'hidden' },
  light: { color: colors.paper },
  eyebrow: { fontFamily: fonts.body, fontWeight: '700', fontSize: 13, letterSpacing: 1, textTransform: 'uppercase', color: colors.pink, marginBottom: space(2) },
  big: { fontFamily: fonts.display, fontSize: 24, lineHeight: 29, marginBottom: space(2) },
  text: { fontFamily: fonts.body, fontSize: 16, lineHeight: 23, marginBottom: space(1) },
  note: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.lilac, marginTop: space(3) },
});
