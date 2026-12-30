import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { mediaUrl } from '../lib/api';
import { colors, fonts, radius, space } from '../lib/theme';
import type { PublicProfile } from '../lib/types';

export const AVATARS: Record<string, number> = {
  sun: require('../../assets/avatars/sun.svg'),
  flower: require('../../assets/avatars/flower.svg'),
  cloud: require('../../assets/avatars/cloud.svg'),
  peach: require('../../assets/avatars/peach.svg'),
  planet: require('../../assets/avatars/planet.svg'),
  spark: require('../../assets/avatars/spark.svg'),
};

export function Screen({ children, scroll = true, style }: { children: ReactNode; scroll?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      {scroll
        ? <ScrollView contentContainerStyle={[styles.content, style]} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        : <View style={[styles.content, { flex: 1 }, style]}>{children}</View>}
    </SafeAreaView>
  );
}

export function Title({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text accessibilityRole="header" style={[styles.title, style]}>{children}</Text>;
}

export function Heading({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text accessibilityRole="header" style={[styles.heading, style]}>{children}</Text>;
}

export function Body({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.body, muted && { color: colors.muted }, style]}>{children}</Text>;
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <Text style={styles.eyebrow}>{children}</Text>;
}

type ButtonKind = 'primary' | 'secondary' | 'quiet' | 'danger';

export function Button({ label, onPress, kind = 'primary', disabled, busy, style }: {
  label: string; onPress: () => void; kind?: ButtonKind; disabled?: boolean; busy?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy }}
      aria-disabled={!!off}
      disabled={!!off}
      onPress={onPress}
      style={({ pressed }) => [styles.button, buttonStyles[kind], off && { opacity: 0.55 }, pressed && { opacity: 0.85 }, style]}>
      {busy
        ? <ActivityIndicator color={kind === 'primary' ? colors.paper : colors.brand} />
        : <Text style={[styles.buttonText, { color: kind === 'primary' ? colors.paper : kind === 'danger' ? colors.error : colors.brand }]}>{label}</Text>}
    </Pressable>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipOn]}>
      <Text style={[styles.chipText, selected && { color: colors.paper }]}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, error, hint, ...input }: TextInputProps & { label: string; error?: string; hint?: string }) {
  return (
    <View style={{ marginBottom: space(4) }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        {...input}
        style={[styles.input, error ? { borderColor: colors.error } : null, input.multiline && { minHeight: 88, textAlignVertical: 'top' }]} />
      {error ? <Text style={styles.error}>{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function FieldLabel({ children }: { children: ReactNode }) {
  return <Text style={styles.label}>{children}</Text>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <Text accessibilityRole="alert" style={styles.error}>{children}</Text> : null;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Avatar({ person, size = 64 }: { person: Pick<PublicProfile, 'photo' | 'avatar' | 'name'>; size?: number }) {
  const source = person.photo ? { uri: mediaUrl(person.photo) } : AVATARS[person.avatar] ?? AVATARS.sun;
  return (
    <Image
      source={source}
      accessibilityLabel={person.photo ? `Photo of ${person.name}` : `${person.name}'s avatar`}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.lilac }}
      contentFit="cover" />
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <View style={styles.center} accessibilityLabel={label}>
      <ActivityIndicator size="large" color={colors.brand2} />
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space(3) }, style]}>{children}</View>;
}

const buttonStyles = StyleSheet.create({
  primary: { backgroundColor: colors.brand },
  secondary: { backgroundColor: colors.paper, borderWidth: 1.5, borderColor: colors.brand },
  quiet: { backgroundColor: 'transparent' },
  danger: { backgroundColor: colors.paper, borderWidth: 1.5, borderColor: colors.error },
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  content: { padding: space(5), paddingBottom: space(10), width: '100%', maxWidth: 640, alignSelf: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream },
  title: { fontFamily: fonts.display, fontSize: 34, lineHeight: 38, color: colors.ink, letterSpacing: -1, marginBottom: space(2) },
  heading: { fontFamily: fonts.display, fontSize: 22, lineHeight: 27, color: colors.ink, letterSpacing: -0.4, marginBottom: space(1) },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 24, color: colors.ink },
  eyebrow: { fontFamily: fonts.body, fontSize: 13, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: colors.accentText, marginBottom: space(2) },
  button: { minHeight: 52, borderRadius: radius.pill, paddingHorizontal: space(6), alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700' },
  chip: { borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.paper, paddingVertical: space(2), paddingHorizontal: space(4), minHeight: 44, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.brand2, borderColor: colors.brand2 },
  chipText: { fontFamily: fonts.body, fontSize: 15, color: colors.ink },
  label: { fontFamily: fonts.body, fontSize: 14, fontWeight: '700', color: colors.ink, marginBottom: space(2) },
  input: { fontFamily: fonts.body, fontSize: 16, color: colors.ink, backgroundColor: colors.paper, borderWidth: 1.5, borderColor: colors.line, borderRadius: radius.field, paddingHorizontal: space(4), paddingVertical: space(3), minHeight: 50 },
  error: { fontFamily: fonts.body, fontSize: 14, color: colors.error, marginTop: space(1) },
  hint: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, marginTop: space(1) },
  card: { backgroundColor: colors.paper, borderRadius: radius.card, padding: space(5), borderWidth: 1, borderColor: colors.line, marginBottom: space(4) },
});

/** Shown next to the name of someone whose selfie matched their photo. */
export function VerifiedBadge({ size = 18 }: { size?: number }) {
  return (
    <View accessible accessibilityLabel="Verified" style={{ marginLeft: 6 }}>
      <Ionicons name="checkmark-circle" size={size} color={colors.brand2} />
    </View>
  );
}
