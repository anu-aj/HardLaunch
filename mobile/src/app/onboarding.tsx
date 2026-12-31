/**
 * Building (or editing) a profile, one decision per screen.
 *
 * The API saves progress by part (about, preferences, personality, quiz, review);
 * each part is split into small screens here. New profiles save a draft whenever a
 * part is finished; edits are saved only at the end, so a finished profile never
 * drops out of matching half-way through an edit.
 */

import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  Avatar, AVATARS, Body, Button, Card, Chip, ChoiceCard, ErrorText, Field, IconButton, Loading, Pill, Portrait, Progress, Row, Screen,
  Stepper, Title,
} from '../components/ui';
import { ApiError, api } from '../lib/api';
import { confirm, notify } from '../lib/confirm';
import { choosePhoto } from '../lib/photos';
import { useSession } from '../lib/session';
import { colors, fonts, space, type } from '../lib/theme';
import type { Profile, Step } from '../lib/types';

type Page =
  | 'name' | 'identity' | 'city' | 'work' | 'photo'
  | 'intention' | 'who'
  | 'interests' | 'prompt'
  | 'quizIntro' | 'question'
  | 'review';

const SCREENS: Record<Exclude<Step, 'matches'>, Page[]> = {
  about: ['name', 'identity', 'city', 'work', 'photo'],
  preferences: ['intention', 'who'],
  personality: ['interests', 'prompt'],
  quiz: ['quizIntro', 'question'],
  review: ['review'],
};
// Where each field is asked, so a server error takes people straight to it.
const FIELD_SCREEN: Record<string, Page> = {
  name: 'name', age: 'name', gender: 'identity', identity_text: 'identity', pronouns: 'identity',
  city: 'city', role: 'work', company: 'work', avatar: 'photo', photo: 'photo',
  intention: 'intention', preferred_genders: 'who', age_min: 'who', age_max: 'who',
  interests: 'interests', prompt: 'prompt', building_toward: 'prompt', answers: 'question',
};
const INTENTION_NOTES: Record<string, string> = {
  'Long-term relationship': 'A committed partner. Includes 15 quick questions, about 3 minutes.',
  'Exploring connections': 'Open to where things go, without pressure.',
  'Casual dating': 'Good company and fun dates, nothing serious for now.',
};
const LETTERS = ['A', 'B', 'C', 'D'];

export default function Onboarding() {
  const { config, me, setMe } = useSession();
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const editing = edit === '1' || me?.profile.status === 'complete';
  const [profile, setProfile] = useState<Profile | null>(me ? { ...me.profile } : null);
  const savedStep = !editing && me?.step && me.step !== 'matches' ? me.step : 'about';
  const [step, setStep] = useState<Exclude<Step, 'matches'>>(savedStep);
  const [screen, setScreen] = useState<Page>(savedStep === 'quiz' && (me?.question_index ?? 0) > 0 ? 'question' : SCREENS[savedStep][0]);
  const [question, setQuestion] = useState(editing ? 0 : me?.question_index ?? 0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const needsQuiz = profile?.intention === config?.quiz_intention;
  const steps = useMemo<Exclude<Step, 'matches'>[]>(
    () => (needsQuiz ? ['about', 'preferences', 'personality', 'quiz', 'review'] : ['about', 'preferences', 'personality', 'review']),
    [needsQuiz]);

  if (!config || !profile) return <Loading />;

  const set = <K extends keyof Profile>(key: K, value: Profile[K]) => setProfile({ ...profile, [key]: value });
  const toggle = (key: 'preferred_genders' | 'interests', value: string, max: number) => {
    const list = profile[key];
    if (list.includes(value)) set(key, list.filter((v) => v !== value));
    else if (list.length < max) set(key, [...list, value]);
  };
  const questions = config.questions;
  const answered = questions.filter((q) => profile.answers[String(q.id)]).length;

  function showErrors(e: unknown) {
    if (e instanceof ApiError && Object.keys(e.fields).length) {
      setErrors(e.fields);
      const target = Object.keys(e.fields).map((f) => FIELD_SCREEN[f]).find(Boolean);
      if (target) {
        const owner = (Object.keys(SCREENS) as (keyof typeof SCREENS)[]).find((s) => SCREENS[s].includes(target));
        if (owner) setStep(owner);
        setScreen(target);
      }
    } else {
      notify('Not saved', e instanceof Error ? e.message : 'Please try again.');
    }
  }

  /** Move to another part. New profiles save a draft on the way. */
  async function goToStep(next: Exclude<Step, 'matches'>, nextScreen: Page, nextQuestion = 0) {
    setErrors({});
    if (!editing) {
      setBusy(true);
      try {
        const saved = await api.saveDraft(profile!, next, nextQuestion);
        setMe(saved);
        setProfile({ ...saved.profile });
      } catch (e) {
        setBusy(false);
        return showErrors(e);
      }
      setBusy(false);
    }
    setStep(next);
    setScreen(nextScreen);
    setQuestion(nextQuestion);
  }

  async function submit(confirmTypeChange = false): Promise<void> {
    setBusy(true);
    setErrors({});
    try {
      const saved = await api.complete(profile!, confirmTypeChange);
      setMe(saved);
      if (saved.matches_refreshed) notify('Relationship type changed', 'Your introductions have been refreshed to match.');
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

  const stepIndex = steps.indexOf(step);
  const inStep = SCREENS[step];
  const screenIndex = inStep.indexOf(screen);
  const fraction = screen === 'question' ? (1 + answered / questions.length) / 2 : (screenIndex + 1) / inStep.length;

  function next() {
    if (screen === 'question') {
      if (question < questions.length - 1) return setQuestion(question + 1);
    } else if (screenIndex < inStep.length - 1) {
      setErrors({});
      return setScreen(inStep[screenIndex + 1]);
    }
    const following = steps[stepIndex + 1];
    if (following) goToStep(following, SCREENS[following][0]);
  }

  function back() {
    if (screen === 'question' && question > 0) return setQuestion(question - 1);
    if (screenIndex > 0) return setScreen(inStep[screenIndex - 1]);
    const previous = steps[stepIndex - 1];
    if (!previous) return editing ? router.back() : undefined;
    const last = SCREENS[previous].at(-1)!;
    goToStep(previous, last, previous === 'quiz' ? questions.length - 1 : 0);
  }

  // What must be filled in before Continue works. The API checks everything again.
  const age = profile.age || 0;
  const ready: Record<Page, boolean> = {
    name: profile.name.trim().length > 0 && age >= 18 && age <= 99,
    identity: !!profile.gender,
    city: !!profile.city,
    work: true,
    photo: true,
    intention: !!profile.intention,
    who: profile.preferred_genders.length > 0 && profile.age_min <= profile.age_max,
    interests: profile.interests.length > 0,
    prompt: profile.building_toward.trim().length > 0,
    quizIntro: true,
    question: !!profile.answers[String(questions[question]?.id)],
    review: true,
  };
  const isFirst = stepIndex === 0 && screenIndex === 0;
  const onLastQuestion = screen === 'question' && question === questions.length - 1;
  const continueLabel = screen === 'review' ? (editing ? 'Save changes' : 'Launch my profile')
    : screen === 'quizIntro' ? 'Start' : screen === 'photo' && !profile.photo ? 'Use avatar'
      : screen === 'work' && !profile.role.trim() && !profile.company.trim() ? 'Skip' : 'Continue';

  async function addPhoto() {
    const form = await choosePhoto();
    if (!form) return;
    setBusy(true);
    try {
      const saved = await api.uploadPhoto(form);
      setMe(saved);
      setProfile({ ...profile!, photo: saved.profile.photo });
    } catch (e) {
      notify('Photo not saved', e instanceof ApiError ? e.message : 'Please try another photo.');
    } finally {
      setBusy(false);
    }
  }

  const footer = (
    <>
      <Button kind="secondary" label="Back" onPress={back} disabled={isFirst && !editing || busy} style={{ flex: 1 }} />
      <Button label={continueLabel} busy={busy} style={{ flex: 2 }}
        disabled={!ready[screen] || (onLastQuestion && answered < questions.length)}
        onPress={screen === 'review' ? () => submit() : next} />
    </>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen footer={footer}>
        <Row style={{ marginBottom: space(6), gap: space(2) }}>
          <Progress parts={steps.length} current={stepIndex} fraction={fraction} />
          {editing ? <IconButton icon="close" label="Cancel editing" onPress={() => router.back()} /> : null}
        </Row>

        {screen === 'name' && (
          <View>
            <Title>{editing ? 'Your basics' : 'First, what should we call you?'}</Title>
            <Body muted style={styles.lead}>Your first name and age show on your profile.</Body>
            <Field label="First name" value={profile.name} onChangeText={(v) => set('name', v)} maxLength={40}
              error={errors.name} autoComplete="given-name" textContentType="givenName" autoFocus={!editing} returnKeyType="next" />
            <Field label="Age" value={profile.age ? String(profile.age) : ''} keyboardType="number-pad" maxLength={2}
              onChangeText={(v) => set('age', parseInt(v.replace(/\D/g, ''), 10) || 0)} error={errors.age}
              hint={profile.age > 0 && profile.age < 18 ? 'HardLaunch is for people 18 and over.' : 'You must be 18 or older.'} />
          </View>
        )}

        {screen === 'identity' && (
          <View>
            <Title>How do you identify?</Title>
            <Body muted style={styles.lead}>This decides who you can be introduced to.</Body>
            {Object.entries(config.genders).map(([key, label]) => (
              <ChoiceCard key={key} title={label} selected={profile.gender === key} onPress={() => set('gender', key)} />
            ))}
            <ErrorText>{errors.gender}</ErrorText>
            {profile.gender === 'another' && (
              <Field label="How do you describe yourself? (optional)" value={profile.identity_text}
                onChangeText={(v) => set('identity_text', v)} maxLength={60} />
            )}
            <Field label="Pronouns (optional)" value={profile.pronouns} onChangeText={(v) => set('pronouns', v)} maxLength={40} placeholder="e.g. she / her" />
          </View>
        )}

        {screen === 'city' && (
          <View>
            <Title>Where are you based?</Title>
            <Body muted style={styles.lead}>Introductions are only with people in your city.</Body>
            <View style={styles.grid} accessibilityRole="radiogroup">
              {config.cities.map((city) => (
                <View key={city} style={styles.cell}>
                  <ChoiceCard title={city} selected={profile.city === city} onPress={() => set('city', city)} />
                </View>
              ))}
            </View>
            <ErrorText>{errors.city}</ErrorText>
          </View>
        )}

        {screen === 'work' && (
          <View>
            <Title>What do you do?</Title>
            <Body muted style={styles.lead}>Optional. It gives people an easy first question to ask you.</Body>
            <Field label="What you do" value={profile.role} onChangeText={(v) => set('role', v)} maxLength={80} placeholder="e.g. Nurse" />
            <Field label="Where" value={profile.company} onChangeText={(v) => set('company', v)} maxLength={80} />
          </View>
        )}

        {screen === 'photo' && (
          <View>
            <Title>Add a photo of you</Title>
            <Body muted style={styles.lead}>Choose a clear one of your face. Location details are removed.</Body>
            <Pressable accessibilityRole="button" accessibilityLabel={profile.photo ? 'Change photo' : 'Choose a photo'} onPress={addPhoto}>
              <Portrait person={profile} height={240}>
                <Pill label={profile.photo ? 'Change photo' : 'Choose a photo'} icon="camera" tone="dark" style={styles.photoPill} />
              </Portrait>
            </Pressable>
            <Text style={styles.section}>{profile.photo ? 'Avatar (shown if you remove your photo)' : 'Or pick an avatar for now'}</Text>
            <View style={styles.wrap}>
              {config.avatars.filter((a) => AVATARS[a]).map((avatar) => (
                <Pressable key={avatar} accessibilityRole="radio" accessibilityLabel={`${avatar} avatar`} accessibilityState={{ selected: profile.avatar === avatar }}
                  onPress={() => set('avatar', avatar)} style={[styles.avatarPick, profile.avatar === avatar && styles.avatarPickOn]}>
                  <Avatar person={{ avatar, photo: '', name: avatar }} size={52} />
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {screen === 'intention' && (
          <View>
            <Title>What are you looking for?</Title>
            <Body muted style={styles.lead}>You’re only introduced to people looking for the same thing.</Body>
            {config.intentions.map((intention) => (
              <ChoiceCard key={intention} title={intention} description={INTENTION_NOTES[intention]}
                selected={profile.intention === intention} onPress={() => set('intention', intention)} />
            ))}
            <ErrorText>{errors.intention}</ErrorText>
          </View>
        )}

        {screen === 'who' && (
          <View>
            <Title>Who would you like to meet?</Title>
            <Body muted style={styles.lead}>Pick everyone you’re open to. We never widen this to fill your week.</Body>
            <View style={styles.wrap}>
              {Object.entries(config.preferences).map(([key, label]) => (
                <Chip key={key} label={label} selected={profile.preferred_genders.includes(key)} onPress={() => toggle('preferred_genders', key, 4)} />
              ))}
            </View>
            <ErrorText>{errors.preferred_genders}</ErrorText>
            <Text style={styles.section}>Aged between</Text>
            <Row style={{ alignItems: 'stretch' }}>
              <Stepper label="Youngest" value={profile.age_min} min={18} max={Math.min(99, profile.age_max)} onChange={(v) => set('age_min', v)} />
              <Stepper label="Oldest" value={profile.age_max} min={Math.max(18, profile.age_min)} max={99} onChange={(v) => set('age_max', v)} />
            </Row>
            <ErrorText>{errors.age_min || errors.age_max}</ErrorText>
          </View>
        )}

        {screen === 'interests' && (
          <View>
            <Title>What do you love doing?</Title>
            <Body muted style={styles.lead}>Pick up to three. Shared ones become conversation starters.</Body>
            <Text style={styles.counter}>{profile.interests.length} of 3 chosen</Text>
            <View style={styles.wrap}>
              {config.interests.map((interest) => (
                <Chip key={interest} label={interest} selected={profile.interests.includes(interest)}
                  disabled={profile.interests.length >= 3 && !profile.interests.includes(interest)}
                  onPress={() => toggle('interests', interest, 3)} />
              ))}
            </View>
            <ErrorText>{errors.interests}</ErrorText>
          </View>
        )}

        {screen === 'prompt' && (
          <View>
            <Title>In your own words</Title>
            <Body muted style={styles.lead}>Pick a prompt and answer it. This is the first thing people read.</Body>
            {Object.entries(config.prompts).map(([key, label]) => (
              <ChoiceCard key={key} title={label} selected={profile.prompt === key} onPress={() => set('prompt', key)} />
            ))}
            <Field label={config.prompts[profile.prompt] ?? 'Your answer'} value={profile.building_toward}
              onChangeText={(v) => set('building_toward', v)} maxLength={240} multiline error={errors.building_toward}
              placeholder="A sentence or two is plenty" hint={`${profile.building_toward.length} of 240 characters`} />
          </View>
        )}

        {screen === 'quizIntro' && (
          <View>
            <Title>15 quick questions</Title>
            <Body muted style={styles.lead}>About 3 minutes. They help us explain why two people might click.</Body>
            {[
              ['time-outline', 'Your progress saves after every answer'],
              ['happy-outline', 'There are no right or wrong answers'],
              ['lock-closed-outline', 'Your answers are never shown on your profile'],
            ].map(([icon, text]) => (
              <Row key={text} style={{ marginBottom: space(4) }}>
                <View style={styles.bullet}><Ionicons name={icon as 'time-outline'} size={22} color={colors.brand2} /></View>
                <Body style={{ flex: 1 }}>{text}</Body>
              </Row>
            ))}
          </View>
        )}

        {screen === 'question' && (() => {
          const q = questions[question];
          const chosen = profile.answers[String(q.id)];
          const choose = (option: number) => {
            const answers = { ...profile.answers, [String(q.id)]: option };
            setProfile({ ...profile, answers });
            const nextQuestion = Math.min(question + 1, questions.length - 1);
            if (!editing) api.saveDraft({ ...profile, answers }, 'quiz', nextQuestion).then(setMe).catch(() => undefined);
            if (question < questions.length - 1) setTimeout(() => setQuestion(nextQuestion), 220);
          };
          return (
            <View>
              <Text style={styles.counter}>{q.chapter} · {question + 1} of {questions.length}</Text>
              <Text accessibilityRole="header" style={styles.question}>{q.text}</Text>
              {q.options.map((option, i) => (
                <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: chosen === i + 1, checked: chosen === i + 1 }}
                  onPress={() => choose(i + 1)} style={({ pressed }) => [styles.answer, chosen === i + 1 && styles.answerOn, pressed && { opacity: 0.85 }]}>
                  <Text style={[styles.letter, chosen === i + 1 && styles.letterOn]}>{LETTERS[i]}</Text>
                  <Text style={styles.answerText}>{option}</Text>
                </Pressable>
              ))}
              <ErrorText>{errors.answers}</ErrorText>
            </View>
          );
        })()}

        {screen === 'review' && (
          <View>
            <Title>{editing ? 'Check your changes' : 'Ready to launch?'}</Title>
            <Body muted style={styles.lead}>This is how you’ll appear to an introduction.</Body>
            <Card style={{ padding: 0, overflow: 'hidden' }}>
              <Portrait person={profile} height={200} radius={0} />
              <View style={{ padding: space(5) }}>
                <Text style={styles.name}>{profile.name || 'Your name'}, {profile.age || '–'}</Text>
                <Body muted>{[profile.pronouns, profile.city, profile.role].filter(Boolean).join(' · ')}</Body>
                {profile.building_toward ? (
                  <View style={{ marginTop: space(4) }}>
                    <Text style={styles.prompt}>{config.prompts[profile.prompt]}</Text>
                    <Body>{profile.building_toward}</Body>
                  </View>
                ) : null}
                <View style={[styles.wrap, { marginTop: space(4), marginBottom: 0 }]}>
                  {profile.interests.map((i) => <Pill key={i} label={i} />)}
                </View>
              </View>
            </Card>
            <Body muted>Looking for: <Text style={{ fontFamily: fonts.bold, color: colors.ink }}>{profile.intention || '–'}</Text></Body>
            {!editing && (
              <Body muted style={{ marginTop: space(3) }}>Your first introductions arrive as soon as you launch. After that, new ones come once a week.</Body>
            )}
            {Object.keys(errors).length > 0 && <ErrorText>{Object.values(errors)[0]}</ErrorText>}
          </View>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  lead: { marginBottom: space(6) },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  cell: { width: '48.5%' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginBottom: space(3) },
  section: { ...type.label, color: colors.muted, textTransform: 'uppercase', marginTop: space(5), marginBottom: space(3) },
  counter: { ...type.label, color: colors.accentText, marginBottom: space(3) },
  photoPill: { position: 'absolute', bottom: space(4), alignSelf: 'center' },
  avatarPick: { borderRadius: 32, padding: 3, borderWidth: 2.5, borderColor: 'transparent' },
  avatarPickOn: { borderColor: colors.brand2 },
  question: { ...type.title, fontSize: 24, lineHeight: 31, color: colors.ink, marginBottom: space(6) },
  answer: { flexDirection: 'row', alignItems: 'center', gap: space(3), borderRadius: 16, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.paper, padding: space(4), marginBottom: space(3), minHeight: 60 },
  answerOn: { borderColor: colors.brand2, backgroundColor: '#F7F4FF' },
  letter: { width: 32, height: 32, borderRadius: 16, textAlign: 'center', lineHeight: 32, overflow: 'hidden', backgroundColor: colors.lilac, color: colors.brand, fontFamily: fonts.bold },
  letterOn: { backgroundColor: colors.brand2, color: colors.paper },
  answerText: { ...type.body, flex: 1, color: colors.ink },
  bullet: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.lilac, alignItems: 'center', justifyContent: 'center' },
  name: { ...type.title, fontSize: 26, color: colors.ink },
  prompt: { ...type.label, color: colors.accentText, textTransform: 'uppercase', marginBottom: space(1) },
});
