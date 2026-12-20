/**
 * Building (or editing) a profile: about you, who you'd like to meet, your
 * personality, the 15-question quiz for long-term seekers, then a review.
 * New profiles save a draft at every step; edits are saved only when submitted,
 * so a finished profile never drops out of matching half-way through an edit.
 */

import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  Avatar, AVATARS, Body, Button, Card, Chip, ErrorText, Eyebrow, Field, FieldLabel, Heading, Loading, Row, Screen, Title,
} from '../components/ui';
import { ApiError, api } from '../lib/api';
import { confirm, notify } from '../lib/confirm';
import { useSession } from '../lib/session';
import { colors, fonts, radius, space } from '../lib/theme';
import type { Profile, Step } from '../lib/types';

const FIELD_STEP: Record<string, Step> = {
  name: 'about', age: 'about', pronouns: 'about', gender: 'about', identity_text: 'about', city: 'about',
  role: 'about', company: 'about', photo: 'about',
  intention: 'preferences', preferred_genders: 'preferences', age_min: 'preferences', age_max: 'preferences',
  interests: 'personality', avatar: 'personality', prompt: 'personality', building_toward: 'personality',
  answers: 'quiz',
};
const LETTERS = ['A', 'B', 'C', 'D'];

export default function Onboarding() {
  const { config, me, setMe } = useSession();
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const editing = edit === '1' || me?.profile.status === 'complete';
  const [profile, setProfile] = useState<Profile | null>(me ? { ...me.profile } : null);
  const [step, setStep] = useState<Step>(editing ? 'about' : (me?.step && me.step !== 'matches' ? me.step : 'about'));
  const [question, setQuestion] = useState(editing ? 0 : me?.question_index ?? 0);
  const [ages, setAges] = useState({
    age: me?.profile.age ? String(me.profile.age) : '',
    age_min: String(me?.profile.age_min ?? 18),
    age_max: String(me?.profile.age_max ?? 99),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const needsQuiz = profile?.intention === config?.quiz_intention;
  const steps: Step[] = useMemo(
    () => (needsQuiz ? ['about', 'preferences', 'personality', 'quiz', 'review'] : ['about', 'preferences', 'personality', 'review']),
    [needsQuiz]);

  if (!config || !profile) return <Loading />;

  const set = <K extends keyof Profile>(key: K, value: Profile[K]) => setProfile({ ...profile, [key]: value });
  const toggle = (key: 'preferred_genders' | 'interests', value: string, max: number) => {
    const list = profile[key];
    if (list.includes(value)) set(key, list.filter((v) => v !== value));
    else if (list.length < max) set(key, [...list, value]);
  };
  const withAges = (): Profile => ({
    ...profile,
    age: parseInt(ages.age, 10) || 0,
    age_min: parseInt(ages.age_min, 10) || 0,
    age_max: parseInt(ages.age_max, 10) || 0,
  });

  function showErrors(e: unknown) {
    if (e instanceof ApiError && Object.keys(e.fields).length) {
      setErrors(e.fields);
      const first = steps.find((s) => Object.keys(e.fields).some((f) => FIELD_STEP[f] === s));
      if (first) setStep(first);
    } else {
      notify('Not saved', e instanceof Error ? e.message : 'Please try again.');
    }
  }

  async function go(next: Step, nextQuestion = 0) {
    const current = withAges();
    setErrors({});
    if (!editing) {
      setBusy(true);
      try {
        const saved = await api.saveDraft(current, next, nextQuestion);
        setMe(saved);
        setProfile({ ...saved.profile });
      } catch (e) {
        setBusy(false);
        return showErrors(e);
      }
      setBusy(false);
    } else {
      setProfile(current);
    }
    setStep(next);
    setQuestion(nextQuestion);
  }

  async function submit(confirmTypeChange = false): Promise<void> {
    setBusy(true);
    setErrors({});
    try {
      const saved = await api.complete(withAges(), confirmTypeChange);
      setMe(saved);
      if (saved.matches_refreshed) {
        notify('Relationship type changed', 'Your introductions have been refreshed to match.');
      }
      router.replace('/introductions');
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.message.startsWith('Please confirm the change')) {
        setBusy(false);
        const ok = await confirm('Change relationship type?',
          'Your current introductions will be refreshed, and you can change your type again in a month.', 'Change it');
        if (ok) return submit(true);
        return;
      }
      showErrors(e);
    } finally {
      setBusy(false);
    }
  }

  const index = steps.indexOf(step);
  const back = index > 0 ? () => go(steps[index - 1], steps[index - 1] === 'quiz' ? config.questions.length - 1 : 0) : undefined;
  const next = () => go(steps[index + 1]);

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between', marginBottom: space(4) }}>
        <Eyebrow>{editing ? 'Edit profile' : `Step ${index + 1} of ${steps.length}`}</Eyebrow>
        {editing && <Button kind="quiet" label="Cancel" onPress={() => router.back()} style={{ minHeight: 36 }} />}
      </Row>
      <View style={styles.progress}><View style={[styles.progressFill, { width: `${((index + 1) / steps.length) * 100}%` }]} /></View>

      {step === 'about' && (
        <View>
          <Title>Make it you.</Title>
          <Body muted style={styles.lead}>Your name, age and city appear on your card.</Body>
          <Field label="First name" value={profile.name} onChangeText={(v) => set('name', v)} maxLength={40} error={errors.name} autoComplete="given-name" />
          <Field label="Age" value={ages.age} onChangeText={(v) => setAges({ ...ages, age: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={2} error={errors.age} hint="You must be 18 or older." />
          <FieldLabel>I am</FieldLabel>
          <Row style={styles.wrap}>
            {Object.entries(config.genders).map(([key, label]) => (
              <Chip key={key} label={label} selected={profile.gender === key} onPress={() => set('gender', key)} />
            ))}
          </Row>
          <ErrorText>{errors.gender}</ErrorText>
          {profile.gender === 'another' && (
            <Field label="How do you describe yourself? (optional)" value={profile.identity_text} onChangeText={(v) => set('identity_text', v)} maxLength={60} />
          )}
          <Field label="Pronouns (optional)" value={profile.pronouns} onChangeText={(v) => set('pronouns', v)} maxLength={40} placeholder="e.g. she / her" />
          <FieldLabel>City</FieldLabel>
          <Row style={styles.wrap}>
            {config.cities.map((city) => <Chip key={city} label={city} selected={profile.city === city} onPress={() => set('city', city)} />)}
          </Row>
          <ErrorText>{errors.city}</ErrorText>
          <Field label="What you do (optional)" value={profile.role} onChangeText={(v) => set('role', v)} maxLength={80} />
          <Field label="Where (optional)" value={profile.company} onChangeText={(v) => set('company', v)} maxLength={80} />
        </View>
      )}

      {step === 'preferences' && (
        <View>
          <Title>What are you looking for?</Title>
          <Body muted style={styles.lead}>You’re only introduced to people with the same intention.</Body>
          {config.intentions.map((intention) => (
            <Pressable key={intention} accessibilityRole="radio" accessibilityState={{ selected: profile.intention === intention }}
              onPress={() => set('intention', intention)} style={[styles.option, profile.intention === intention && styles.optionOn]}>
              <Text style={[styles.optionTitle, profile.intention === intention && { color: colors.paper }]}>{intention}</Text>
              {intention === config.quiz_intention && (
                <Text style={[styles.optionNote, profile.intention === intention && { color: colors.lilac }]}>Includes a 15-question compatibility quiz</Text>
              )}
            </Pressable>
          ))}
          <ErrorText>{errors.intention}</ErrorText>
          <FieldLabel>I’d like to meet</FieldLabel>
          <Row style={styles.wrap}>
            {Object.entries(config.preferences).map(([key, label]) => (
              <Chip key={key} label={label} selected={profile.preferred_genders.includes(key)} onPress={() => toggle('preferred_genders', key, 4)} />
            ))}
          </Row>
          <ErrorText>{errors.preferred_genders}</ErrorText>
          <Row style={{ marginTop: space(4), alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Youngest" value={ages.age_min} keyboardType="number-pad" maxLength={2} onChangeText={(v) => setAges({ ...ages, age_min: v.replace(/\D/g, '') })} error={errors.age_min} /></View>
            <View style={{ flex: 1 }}><Field label="Oldest" value={ages.age_max} keyboardType="number-pad" maxLength={2} onChangeText={(v) => setAges({ ...ages, age_max: v.replace(/\D/g, '') })} error={errors.age_max} /></View>
          </Row>
        </View>
      )}

      {step === 'personality' && (
        <View>
          <Title>A little more about you.</Title>
          <FieldLabel>Up to three interests</FieldLabel>
          <Row style={styles.wrap}>
            {config.interests.map((interest) => (
              <Chip key={interest} label={interest} selected={profile.interests.includes(interest)} onPress={() => toggle('interests', interest, 3)} />
            ))}
          </Row>
          <ErrorText>{errors.interests}</ErrorText>
          <FieldLabel>Avatar</FieldLabel>
          <Row style={[styles.wrap, { marginBottom: space(1) }]}>
            {config.avatars.filter((a) => AVATARS[a]).map((avatar) => (
              <Pressable key={avatar} accessibilityRole="radio" accessibilityLabel={`${avatar} avatar`} accessibilityState={{ selected: profile.avatar === avatar }}
                onPress={() => set('avatar', avatar)} style={[styles.avatarPick, profile.avatar === avatar && styles.avatarPickOn]}>
                <Avatar person={{ avatar, photo: '', name: avatar }} size={52} />
              </Pressable>
            ))}
          </Row>
          <Body muted style={{ fontSize: 13, marginBottom: space(4) }}>You can add a photo from the You tab once your profile is ready.</Body>
          <FieldLabel>Your prompt</FieldLabel>
          <Row style={styles.wrap}>
            {Object.entries(config.prompts).map(([key, label]) => (
              <Chip key={key} label={label} selected={profile.prompt === key} onPress={() => set('prompt', key)} />
            ))}
          </Row>
          <Field label={config.prompts[profile.prompt] ?? 'Your answer'} value={profile.building_toward} onChangeText={(v) => set('building_toward', v)}
            maxLength={240} multiline error={errors.building_toward} hint={`${profile.building_toward.length}/240`} />
        </View>
      )}

      {step === 'quiz' && (() => {
        const q = config.questions[question];
        const chosen = profile.answers[String(q.id)];
        const choose = (option: number) => {
          const answers = { ...profile.answers, [String(q.id)]: option };
          setProfile({ ...profile, answers });
          const nextQuestion = Math.min(question + 1, config.questions.length - 1);
          if (!editing) api.saveDraft({ ...withAges(), answers }, 'quiz', nextQuestion).then(setMe).catch(() => undefined);
          if (question < config.questions.length - 1) setTimeout(() => setQuestion(nextQuestion), 180);
        };
        const answered = Object.keys(profile.answers).filter((id) => config.questions.some((x) => String(x.id) === id)).length;
        return (
          <View>
            <Eyebrow>{q.chapter} · Question {question + 1} of {config.questions.length}</Eyebrow>
            <View style={styles.quizTrack} accessibilityLabel={`${answered} of ${config.questions.length} answered`}>
              <View style={[styles.quizFill, { width: `${(answered / config.questions.length) * 100}%` }]} />
              <Text style={[styles.heart, { left: `${(answered / config.questions.length) * 92}%` }]}>♥</Text>
            </View>
            <Heading style={{ fontSize: 24, lineHeight: 30, marginVertical: space(4) }}>{q.text}</Heading>
            {q.options.map((option, i) => (
              <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: chosen === i + 1 }}
                onPress={() => choose(i + 1)} style={[styles.answer, chosen === i + 1 && styles.optionOn]}>
                <Text style={[styles.letter, chosen === i + 1 && { backgroundColor: colors.pink, color: colors.brandDeep }]}>{LETTERS[i]}</Text>
                <Text style={[styles.answerText, chosen === i + 1 && { color: colors.paper }]}>{option}</Text>
              </Pressable>
            ))}
            <ErrorText>{errors.answers}</ErrorText>
            <Row style={{ justifyContent: 'space-between', marginTop: space(2) }}>
              <Button kind="quiet" label="Previous question" disabled={question === 0} onPress={() => setQuestion(question - 1)} />
              {question < config.questions.length - 1 && chosen
                ? <Button kind="quiet" label="Next question" onPress={() => setQuestion(question + 1)} />
                : null}
            </Row>
            {answered < config.questions.length && (
              <Body muted style={{ fontSize: 13, marginTop: space(2) }}>Answer all {config.questions.length} to continue. There are no wrong answers.</Body>
            )}
          </View>
        );
      })()}

      {step === 'review' && (
        <View>
          <Title>Ready to launch?</Title>
          <Body muted style={styles.lead}>This is how your card looks to an introduction.</Body>
          <Card>
            <Row>
              <Avatar person={profile} size={72} />
              <View style={{ flex: 1 }}>
                <Heading>{profile.name || 'Your name'}, {ages.age || '–'}</Heading>
                <Body muted>{[profile.pronouns, profile.city].filter(Boolean).join(' · ')}</Body>
              </View>
            </Row>
            {[profile.role, profile.company].some(Boolean) && <Body style={{ marginTop: space(3) }}>{[profile.role, profile.company].filter(Boolean).join(' · ')}</Body>}
            {profile.building_toward ? (
              <View style={{ marginTop: space(3) }}>
                <Eyebrow>{config.prompts[profile.prompt]}</Eyebrow>
                <Body>{profile.building_toward}</Body>
              </View>
            ) : null}
            <Row style={[styles.wrap, { marginTop: space(3) }]}>
              {profile.interests.map((i) => <Text key={i} style={styles.tag}>{i}</Text>)}
            </Row>
          </Card>
          <Body muted style={{ marginBottom: space(4) }}>Looking for: {profile.intention || '–'}</Body>
          {Object.keys(errors).length > 0 && <ErrorText>{Object.values(errors)[0]}</ErrorText>}
          <Button label={editing ? 'Save changes' : 'Launch my profile'} busy={busy} onPress={() => submit()} />
        </View>
      )}

      {step !== 'review' && (
        <View style={styles.nav}>
          {back ? <Button kind="secondary" label="Back" onPress={back} style={{ flex: 1 }} /> : <View style={{ flex: 1 }} />}
          <Button label="Continue" busy={busy} onPress={next} style={{ flex: 2 }}
            disabled={step === 'quiz' && config.questions.some((q) => !profile.answers[String(q.id)])} />
        </View>
      )}
      {step === 'review' && back && <Button kind="quiet" label="Back" onPress={back} style={{ marginTop: space(2) }} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  lead: { marginBottom: space(6) },
  wrap: { flexWrap: 'wrap', gap: space(2), marginBottom: space(3) },
  progress: { height: 6, borderRadius: 3, backgroundColor: colors.line, marginBottom: space(6), overflow: 'hidden' },
  progressFill: { height: 6, backgroundColor: colors.pinkMid },
  option: { borderRadius: 18, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.paper, padding: space(4), marginBottom: space(3) },
  optionOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  optionTitle: { fontFamily: fonts.display, fontSize: 18, color: colors.ink },
  optionNote: { fontFamily: fonts.body, fontSize: 14, color: colors.muted, marginTop: 2 },
  avatarPick: { borderRadius: 32, padding: 3, borderWidth: 2.5, borderColor: 'transparent' },
  avatarPickOn: { borderColor: colors.pinkMid },
  quizTrack: { height: 10, borderRadius: 5, backgroundColor: colors.line, marginTop: space(2), marginBottom: space(2) },
  quizFill: { height: 10, borderRadius: 5, backgroundColor: colors.pink },
  heart: { position: 'absolute', top: -9, fontSize: 22, color: colors.pinkDeep },
  answer: { flexDirection: 'row', alignItems: 'center', gap: space(3), borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.paper, paddingVertical: space(3), paddingHorizontal: space(3), marginBottom: space(3), minHeight: 56 },
  letter: { width: 32, height: 32, borderRadius: 16, textAlign: 'center', lineHeight: 32, overflow: 'hidden', backgroundColor: colors.lilac, color: colors.brand, fontFamily: fonts.body, fontWeight: '700' },
  answerText: { flex: 1, fontFamily: fonts.body, fontSize: 16, color: colors.ink },
  tag: { fontFamily: fonts.body, fontSize: 14, color: colors.brand, backgroundColor: colors.lilac, borderRadius: radius.pill, paddingHorizontal: space(3), paddingVertical: space(1), overflow: 'hidden' },
  nav: { flexDirection: 'row', gap: space(3), marginTop: space(6) },
});
