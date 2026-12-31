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

/** One file per weight: phones ignore fontWeight on custom fonts, so bold is its own family. */
export const fonts = {
  display: 'Bricolage',
  body: 'Instrument',
  bold: 'InstrumentBold',
};

export const radius = { card: 20, pill: 999, field: 14, sheet: 24 };

/** The background each avatar is drawn on, so it fills a card edge to edge without a visible box. */
export const AVATAR_TINTS: Record<string, string> = {
  sun: '#F7DF89', flower: '#EAE1F4', cloud: '#E0EBD8', peach: '#FADDD3', planet: '#E0E7F6', spark: '#F8DEEA',
};

/** Type scale: one display size per screen, then heading, body and small. */
export const type = {
  title: { fontFamily: 'Bricolage', fontSize: 28, lineHeight: 34, letterSpacing: -0.6 },
  heading: { fontFamily: 'Bricolage', fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  body: { fontFamily: 'Instrument', fontSize: 16, lineHeight: 24 },
  small: { fontFamily: 'Instrument', fontSize: 14, lineHeight: 20 },
  label: { fontFamily: 'InstrumentBold', fontSize: 13, lineHeight: 18, letterSpacing: 0.4 },
};
export const space = (n: number) => n * 4;
