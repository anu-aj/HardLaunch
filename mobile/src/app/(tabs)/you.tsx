import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { Body, Button, Card, Eyebrow, Heading, ListRow, Pill, Portrait, Row, Screen, Title, VerifiedBadge } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { confirm, notify } from '../../lib/confirm';
import { unregisterPush } from '../../lib/notifications';
import { useSession } from '../../lib/session';
import { colors, fonts, radius, space, type } from '../../lib/theme';
import { useLoad } from '../../lib/useLoad';
import { choosePhoto as pickPhoto, photoForm } from '../../lib/photos';

export default function You() {
  const { me, setMe, config } = useSession();
  const { signOut } = useAuth();
  const { data } = useLoad(api.matches);
  const [busy, setBusy] = useState('');
  const [pose, setPose] = useState<{ id: number; pose: string } | null>(null);
  if (!me) return null;
  const profile = me.profile;
  const wavelength = data?.wavelength;

  async function choosePhoto() {
    const form = await pickPhoto();
    if (!form) return;
    setBusy('photo');
    try {
      setMe(await api.uploadPhoto(form));
    } catch (e) {
      notify('Photo not saved', e instanceof ApiError ? e.message : 'Please try another photo.');
    } finally {
      setBusy('');
    }
  }

  async function startVerification() {
    setBusy('verify');
    try {
      setPose(await api.startVerification());
    } catch (e) {
      notify('Verification', e instanceof ApiError ? e.message : 'Please try again.');
    } finally {
      setBusy('');
    }
  }

  async function takeSelfie() {
    if (!pose) return;
    // A live camera photo, not one from the library. The web build has no camera picker, so it uses files.
    let picked: ImagePicker.ImagePickerResult;
    if (Platform.OS === 'web') {
      picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    } else {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        notify('Camera needed', 'Allow camera access in Settings to take your verification selfie.');
        return;
      }
      picked = await ImagePicker.launchCameraAsync({ cameraType: ImagePicker.CameraType.front, quality: 0.9 });
    }
    if (picked.canceled || !picked.assets[0]) return;
    setBusy('selfie');
    try {
      setMe(await api.submitSelfie(pose.id, photoForm(picked.assets[0], 'selfie.jpg')));
      setPose(null);
    } catch (e) {
      notify('Selfie not sent', e instanceof ApiError ? e.message : 'Please try again.');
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

  const signOutNow = async () => { await unregisterPush(); await signOut(); router.replace('/sign-in'); };

  return (
    <Screen>
      <Title>You</Title>
      {me.restricted || me.notice ? (
        <Card style={{ backgroundColor: colors.blush, borderColor: colors.blush }}>
          <Heading>A note from the HardLaunch team</Heading>
          {me.restricted ? <Body>{me.restricted}</Body> : null}
          {me.notice ? <Body style={{ marginTop: space(2) }}>{me.notice}</Body> : null}
        </Card>
      ) : null}

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <Portrait person={profile} height={240} radius={0}>
          <View style={styles.overlay}><Pill tone="plain" label={profile.intention} /></View>
        </Portrait>
        <View style={{ padding: space(4) }}>
          <Row style={{ gap: space(1) }}>
            <Heading style={{ marginBottom: 0 }}>{profile.name}, {profile.age}</Heading>
            {me.verified ? <VerifiedBadge /> : null}
          </Row>
          <Body muted>{[profile.pronouns, profile.city].filter(Boolean).join(' · ')}</Body>
          {profile.building_toward ? (
            <View style={styles.quote}>
              <Eyebrow>{config?.prompts[profile.prompt]}</Eyebrow>
              <Body>{profile.building_toward}</Body>
            </View>
          ) : null}
          <Row style={{ marginTop: space(4), gap: space(2), flexWrap: 'wrap' }}>
            <Button label="Edit profile" onPress={() => router.push({ pathname: '/onboarding', params: { edit: '1' } })} style={{ flexGrow: 1 }} />
            <Button kind="secondary" label={profile.photo ? 'Change photo' : 'Add a photo'} busy={busy === 'photo'} onPress={choosePhoto} style={{ flexGrow: 1 }} />
          </Row>
          <Body muted style={styles.note}>Location and camera details are removed from every photo. Your relationship type can change once a month.</Body>
        </View>
      </Card>

      {!me.verified && !me.restricted && profile.status === 'complete' ? (
        <Card>
          <Row><Ionicons name="shield-checkmark-outline" size={22} color={colors.brand} /><Heading style={{ marginBottom: 0 }}>Get verified</Heading></Row>
          {me.verification?.status === 'pending' ? (
            <Body muted>Your selfie is with our team. It usually takes less than a day.</Body>
          ) : pose ? (
            <>
              <Body>Take a selfie doing this:</Body>
              <Text style={styles.pose}>{pose.pose}</Text>
              <Body muted style={styles.note}>Our team compares it with your profile photo, then deletes it.</Body>
              <Button label="Take selfie" busy={busy === 'selfie'} onPress={takeSelfie} style={{ marginTop: space(3) }} />
            </>
          ) : (
            <>
              <Body muted>
                {me.verification?.status === 'rejected'
                  ? `Your last selfie didn’t work${me.verification.reason ? `: ${me.verification.reason}` : '.'} You can try again.`
                  : 'A verified badge shows people your photo is really you. Verified profiles get more replies.'}
              </Body>
              {profile.photo
                ? <Button kind="secondary" label="Verify my photo" busy={busy === 'verify'} onPress={startVerification} style={{ marginTop: space(3) }} />
                : <Body muted style={styles.note}>Add a photo of yourself first.</Body>}
            </>
          )}
        </Card>
      ) : null}

      {wavelength && (
        <Card style={{ backgroundColor: colors.brand, borderColor: colors.brand }}>
          <Text style={[styles.light, styles.eyebrow]}>How you connect</Text>
          <Text style={[styles.light, styles.big]}>{wavelength.title}</Text>
          <Text style={[styles.light, styles.text]}>{wavelength.text}</Text>
          {wavelength.strengths.map((s) => <Text key={s} style={[styles.light, styles.text]}>• {s}</Text>)}
          <Text style={[styles.light, styles.darkNote]}>{wavelength.note}</Text>
        </Card>
      )}

      <Text style={styles.section}>Account</Text>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {profile.photo ? <ListRow icon="happy-outline" label="Use my avatar instead of a photo" onPress={removePhoto} /> : null}
        <ListRow icon="log-out-outline" label="Sign out" onPress={signOutNow} />
        <ListRow icon="trash-outline" label="Delete my profile" detail="Removes everything, for good" destructive last onPress={deleteAccount} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', left: space(3), bottom: space(3) },
  quote: { marginTop: space(4), backgroundColor: colors.cream, borderRadius: 14, padding: space(3) },
  note: { ...type.small, color: colors.muted, marginTop: space(2) },
  section: { ...type.label, color: colors.muted, textTransform: 'uppercase', marginTop: space(4), marginBottom: space(3) },
  pose: { fontFamily: fonts.display, fontSize: 20, color: colors.brand, marginVertical: space(3) },
  light: { color: colors.paper },
  eyebrow: { fontFamily: fonts.body, fontWeight: '700', fontSize: 13, letterSpacing: 1, textTransform: 'uppercase', color: colors.pink, marginBottom: space(2) },
  big: { fontFamily: fonts.display, fontSize: 24, lineHeight: 29, marginBottom: space(2) },
  text: { fontFamily: fonts.body, fontSize: 16, lineHeight: 23, marginBottom: space(1) },
  darkNote: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.lilac, marginTop: space(3) },
});
