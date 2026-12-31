import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { mediaUrl } from '../lib/api';
import { AVATAR_TINTS, colors, fonts, radius, space, type } from '../lib/theme';
import type { PublicProfile } from '../lib/types';

export const AVATARS: Record<string, number> = {
  sun: require('../../assets/avatars/sun.svg'),
  flower: require('../../assets/avatars/flower.svg'),
  cloud: require('../../assets/avatars/cloud.svg'),
  peach: require('../../assets/avatars/peach.svg'),
  planet: require('../../assets/avatars/planet.svg'),
  spark: require('../../assets/avatars/spark.svg'),
};

/**
 * A screen. `footer` pins actions to the bottom, within thumb reach, above the
 * home indicator; `top` is false under a navigation header, which already
 * handles the status bar.
 */
export function Screen({ children, scroll = true, style, footer, top = true }: {
  children: ReactNode; scroll?: boolean; style?: StyleProp<ViewStyle>; footer?: ReactNode; top?: boolean;
}) {
  return (
    <SafeAreaView style={styles.screen} edges={top ? ['top', 'left', 'right'] : ['left', 'right']}>
      {scroll
        ? <ScrollView contentContainerStyle={[styles.content, footer ? { paddingBottom: space(6) } : null, style]}
            keyboardShouldPersistTaps="handled">{children}</ScrollView>
        : <View style={[styles.content, { flex: 1 }, style]}>{children}</View>}
      {footer ? <BottomBar>{footer}</BottomBar> : null}
    </SafeAreaView>
  );
}

/** Actions fixed to the bottom of the screen. */
export function BottomBar({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, space(3)) }]}>
      <View style={styles.bottomInner}>{children}</View>
    </View>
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

/** 'forward' (coral) is only for actions that move a relationship on: meet, message, send. */
type ButtonKind = 'primary' | 'forward' | 'secondary' | 'quiet' | 'danger';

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
        ? <ActivityIndicator color={kind === 'primary' || kind === 'forward' ? colors.paper : colors.brand} />
        : <Text style={[styles.buttonText, { color: kind === 'primary' || kind === 'forward' ? colors.paper : kind === 'danger' ? colors.error : colors.brand }]}>{label}</Text>}
    </Pressable>
  );
}

/** A tag people can pick several of. Selected chips show a tick, so state never relies on colour alone. */
export function Chip({ label, selected, onPress, disabled }: { label: string; selected: boolean; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, selected && styles.chipOn, disabled && !selected && { opacity: 0.45 }, pressed && { opacity: 0.8 }]}>
      {selected ? <Ionicons name="checkmark" size={16} color={colors.paper} style={{ marginRight: 4 }} /> : null}
      <Text style={[styles.chipText, selected && { color: colors.paper }]}>{label}</Text>
    </Pressable>
  );
}

/** One of a few options: a full-width card with a radio mark. */
export function ChoiceCard({ title, description, selected, onPress, icon }: {
  title: string; description?: string; selected: boolean; onPress: () => void; icon?: IconName;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={description ? `${title}. ${description}` : title}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, selected && styles.choiceOn, pressed && { opacity: 0.85 }]}>
      {icon ? <Ionicons name={icon} size={22} color={selected ? colors.brand2 : colors.muted} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={styles.choiceTitle}>{title}</Text>
        {description ? <Text style={styles.choiceText}>{description}</Text> : null}
      </View>
      <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? colors.brand2 : colors.line} />
    </Pressable>
  );
}

/** A number with large minus and plus buttons: easier than typing on a phone. */
export function Stepper({ label, value, onChange, min, max }: {
  label: string; value: number; onChange: (value: number) => void; min: number; max: number;
}) {
  const step = (by: number) => onChange(Math.min(max, Math.max(min, value + by)));
  return (
    <View style={styles.stepper} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ min, max, now: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}>
      <Text style={styles.stepperLabel}>{label}</Text>
      <View style={styles.stepperRow}>
        <IconButton icon="remove" label={`Fewer: ${label}`} onPress={() => step(-1)} disabled={value <= min} />
        <Text style={styles.stepperValue}>{value}</Text>
        <IconButton icon="add" label={`More: ${label}`} onPress={() => step(1)} disabled={value >= max} />
      </View>
    </View>
  );
}

type IconName = ComponentProps<typeof Ionicons>['name'];

export function IconButton({ icon, label, onPress, disabled, color = colors.brand, size = 22, style }: {
  icon: IconName; label: string; onPress: () => void; disabled?: boolean; color?: string; size?: number; style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} hitSlop={8}
      style={({ pressed }) => [styles.iconButton, disabled && { opacity: 0.35 }, pressed && { backgroundColor: colors.lilac }, style]}>
      <Ionicons name={icon} size={size} color={color} />
    </Pressable>
  );
}

/** Progress through sign-up, one segment per part. */
export function Progress({ parts, current, fraction }: { parts: number; current: number; fraction: number }) {
  return (
    <View style={styles.progress} accessible accessibilityRole="progressbar"
      accessibilityLabel={`Part ${current + 1} of ${parts}`}>
      {Array.from({ length: parts }, (_, i) => (
        <View key={i} style={styles.progressPart}>
          <View style={[styles.progressFill, { width: `${i < current ? 100 : i === current ? Math.max(8, fraction * 100) : 0}%` }]} />
        </View>
      ))}
    </View>
  );
}

/** A short status label: on cards, in headers. */
export function Pill({ label, icon, tone = 'brand', style }: {
  label: string; icon?: IconName; tone?: 'brand' | 'pink' | 'plain' | 'dark'; style?: StyleProp<ViewStyle>;
}) {
  const tones = {
    brand: { bg: colors.lilac, fg: colors.brand },
    pink: { bg: colors.blush, fg: colors.accentText },
    plain: { bg: colors.paper, fg: colors.ink },
    dark: { bg: colors.brandDeep, fg: colors.paper },
  }[tone];
  return (
    <View style={[styles.pill, { backgroundColor: tones.bg }, style]}>
      {icon ? <Ionicons name={icon} size={14} color={tones.fg} /> : null}
      <Text style={[styles.pillText, { color: tones.fg }]}>{label}</Text>
    </View>
  );
}

/** A row in a settings-style list. */
export function ListRow({ icon, label, detail, onPress, destructive, last }: {
  icon: IconName; label: string; detail?: string; onPress: () => void; destructive?: boolean; last?: boolean;
}) {
  const tint = destructive ? colors.error : colors.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={detail ? `${label}, ${detail}` : label} onPress={onPress}
      style={({ pressed }) => [styles.listRow, !last && styles.listDivider, pressed && { backgroundColor: colors.cream }]}>
      <Ionicons name={icon} size={22} color={destructive ? colors.error : colors.brand2} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.listLabel, { color: tint }]}>{label}</Text>
        {detail ? <Text style={styles.listDetail}>{detail}</Text> : null}
      </View>
      {!destructive ? <Ionicons name="chevron-forward" size={18} color={colors.muted} /> : null}
    </Pressable>
  );
}

export interface SheetAction { label: string; icon: IconName; onPress: () => void; destructive?: boolean; detail?: string }

/** A menu that slides up from the bottom: for actions that shouldn't sit on the screen all the time. */
export function ActionSheet({ visible, title, actions, onClose }: {
  visible: boolean; title?: string; actions: SheetAction[]; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close menu" />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, space(4)) }]} accessibilityViewIsModal>
        <View style={styles.grabber} />
        {title ? <Text style={styles.sheetTitle}>{title}</Text> : null}
        {actions.map((action) => (
          <Pressable key={action.label} accessibilityRole="button" accessibilityLabel={action.label} accessibilityHint={action.detail}
            onPress={() => { onClose(); action.onPress(); }}
            style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: colors.cream }]}>
            <Ionicons name={action.icon} size={22} color={action.destructive ? colors.error : colors.brand} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.sheetLabel, action.destructive && { color: colors.error }]}>{action.label}</Text>
              {action.detail ? <Text style={styles.sheetDetail}>{action.detail}</Text> : null}
            </View>
          </Pressable>
        ))}
        <Button kind="secondary" label="Cancel" onPress={onClose} style={{ marginTop: space(2) }} />
      </View>
    </Modal>
  );
}

/** A large picture of someone: their photo, or their avatar on its own colour. */
export function Portrait({ person, height = 220, radius: r = radius.card, children }: {
  person: Pick<PublicProfile, 'photo' | 'avatar' | 'name'>; height?: number; radius?: number; children?: ReactNode;
}) {
  const tint = AVATAR_TINTS[person.avatar] ?? colors.lilac;
  return (
    <View style={{ height, borderRadius: r, overflow: 'hidden', backgroundColor: tint, alignItems: 'center', justifyContent: 'center' }}>
      {person.photo
        ? <Image source={{ uri: mediaUrl(person.photo) }} accessibilityLabel={`Photo of ${person.name}`} style={StyleSheet.absoluteFill} contentFit="cover" />
        : <Image source={AVATARS[person.avatar] ?? AVATARS.sun} accessibilityLabel={`${person.name}'s avatar`}
            style={{ width: height * 0.7, height: height * 0.7 }} contentFit="contain" />}
      {children ? <View style={StyleSheet.absoluteFill} pointerEvents="box-none">{children}</View> : null}
    </View>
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
  forward: { backgroundColor: colors.pinkDeep },
  secondary: { backgroundColor: colors.paper, borderWidth: 1.5, borderColor: colors.brand },
  quiet: { backgroundColor: 'transparent' },
  danger: { backgroundColor: colors.paper, borderWidth: 1.5, borderColor: colors.error },
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  content: { padding: space(5), paddingBottom: space(10), width: '100%', maxWidth: 640, alignSelf: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream },
  title: { ...type.title, color: colors.ink, marginBottom: space(2) },
  heading: { ...type.heading, color: colors.ink, marginBottom: space(1) },
  body: { ...type.body, color: colors.ink },
  eyebrow: { ...type.label, textTransform: 'uppercase', color: colors.accentText, marginBottom: space(2) },
  button: { minHeight: 56, borderRadius: radius.pill, paddingHorizontal: space(6), alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontFamily: fonts.bold, fontSize: 16 },
  chip: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.paper, paddingVertical: space(2), paddingHorizontal: space(4), minHeight: 44, justifyContent: 'center' },
  bottomBar: { backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space(3), paddingHorizontal: space(5) },
  bottomInner: { flexDirection: 'row', alignItems: 'center', gap: space(3), width: '100%', maxWidth: 600, alignSelf: 'center' },
  choice: { flexDirection: 'row', alignItems: 'center', gap: space(3), backgroundColor: colors.paper, borderWidth: 1.5, borderColor: colors.line, borderRadius: 16, padding: space(4), marginBottom: space(3), minHeight: 60 },
  choiceOn: { borderColor: colors.brand2, backgroundColor: '#F7F4FF' },
  choiceTitle: { ...type.body, fontFamily: fonts.bold, color: colors.ink },
  choiceText: { ...type.small, color: colors.muted, marginTop: 2 },
  stepper: { flex: 1, backgroundColor: colors.paper, borderWidth: 1.5, borderColor: colors.line, borderRadius: 16, padding: space(3) },
  stepperLabel: { ...type.label, color: colors.muted, textAlign: 'center' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space(1) },
  stepperValue: { ...type.title, color: colors.ink, minWidth: 44, textAlign: 'center' },
  iconButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  progress: { flexDirection: 'row', gap: space(1), flex: 1 },
  progressPart: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.line, overflow: 'hidden' },
  progressFill: { height: 4, backgroundColor: colors.pinkDeep },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: space(3), paddingVertical: 5 },
  pillText: { ...type.label, letterSpacing: 0.2 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: space(3), paddingHorizontal: space(4), paddingVertical: space(2), minHeight: 56 },
  listDivider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  listLabel: type.body,
  listDetail: { ...type.small, color: colors.muted },
  scrim: { flex: 1, backgroundColor: 'rgba(26, 15, 51, 0.45)' },
  sheet: { backgroundColor: colors.paper, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingHorizontal: space(5), paddingTop: space(2), width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, backgroundColor: colors.line, alignSelf: 'center', marginBottom: space(3) },
  sheetTitle: { ...type.small, color: colors.muted, textAlign: 'center', marginBottom: space(2) },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: space(4), minHeight: 56, paddingHorizontal: space(2), borderRadius: 12 },
  sheetLabel: { ...type.body, fontFamily: fonts.bold, color: colors.ink },
  sheetDetail: { ...type.small, color: colors.muted },
  chipOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  chipText: { fontFamily: fonts.body, fontSize: 15, color: colors.ink },
  label: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink, marginBottom: space(2) },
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
