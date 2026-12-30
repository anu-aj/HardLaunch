/** Colours from the HardLaunch logo (same as the web prototype). */
export const colors = {
  brand: '#312070',
  brand2: '#4B35A8',
  brandDeep: '#1E1248',
  pink: '#FF86AD',
  pinkMid: '#EE578E',
  pinkDeep: '#D43A78',
  accentText: '#C2306C',
  blush: '#FFF1F6',
  cream: '#F6F3FB',
  lilac: '#E9E3FF',
  line: '#DDD6F0',
  ink: '#1E1248',
  muted: '#57507A',  // 6.9:1 on cream: readable at 14px.
  paper: '#FFFFFF',
  error: '#A51D38',
  success: '#2F6B3A',
};

export const fonts = {
  display: 'Bricolage',
  body: 'Instrument',
};

export const radius = { card: 20, pill: 999, field: 14, sheet: 24 };

/** A soft background behind each avatar, so cards without photos still feel personal. */
export const AVATAR_TINTS: Record<string, string> = {
  sun: '#FFF0C2', flower: '#EFE6FF', cloud: '#DFF3EA', peach: '#FFE5DA', planet: '#E2E8FF', spark: '#FFE2EE',
};

/** Type scale: one display size per screen, then heading, body and small. */
export const type = {
  title: { fontFamily: 'Bricolage', fontSize: 28, lineHeight: 34, letterSpacing: -0.6 },
  heading: { fontFamily: 'Bricolage', fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  body: { fontFamily: 'Instrument', fontSize: 16, lineHeight: 24 },
  small: { fontFamily: 'Instrument', fontSize: 14, lineHeight: 20 },
  label: { fontFamily: 'Instrument', fontSize: 13, lineHeight: 18, fontWeight: '700' as const, letterSpacing: 0.4 },
};
export const space = (n: number) => n * 4;
