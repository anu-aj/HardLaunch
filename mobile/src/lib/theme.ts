/** Warm, calm palette: cream ground, plum brand, coral only for the action that moves a relationship forward. */
export const colors = {
  brand: '#2A1A4A',
  brand2: '#3D2A66',
  brandDeep: '#1A0F33',
  pink: '#FFB59E',
  pinkMid: '#E0643F',
  pinkDeep: '#C93A19',
  accentText: '#A5361A',
  blush: '#FFF0E9',
  cream: '#FBF6F0',
  lilac: '#EEE7FF',
  line: '#E2D8CC',
  ink: '#22163D',
  muted: '#5E5574',  // 6.5:1 on cream.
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
  sun: '#FFF0C2', flower: '#EEE7FF', cloud: '#DFF3EA', peach: '#FFE2D6', planet: '#E2E8FF', spark: '#FFE9E0',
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
