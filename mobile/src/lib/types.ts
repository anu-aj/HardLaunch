/** Shapes returned by the HardLaunch API (backend/README.md). */

export type Step = 'about' | 'preferences' | 'personality' | 'quiz' | 'review' | 'matches';

export interface Profile {
  id: string;
  name: string;
  age: number;
  city: string;
  building_toward: string;
  role: string;
  company: string;
  answers: Record<string, number>;
  gender: string;
  identity_text: string;
  pronouns: string;
  preferred_genders: string[];
  age_min: number;
  age_max: number;
  intention: string;
  avatar: string;
  photo: string;
  interests: string[];
  prompt: string;
  status: 'draft' | 'complete';
  saved_step: Step;
  saved_question_index: number;
}

export interface SessionView {
  profile: Profile;
  step: Step;
  question_index: number;
  matches_refreshed?: number;
  standing: 'active' | 'warned' | 'suspended' | 'banned';
  /** A message from the HardLaunch team, e.g. after a warning. */
  notice: string;
  /** Why matching and chat are unavailable right now, or null. */
  restricted: string | null;
  verified: boolean;
  verification: { status: 'pending' | 'rejected' | 'approved'; reason?: string } | null;
}

export type ReportReason = 'fake' | 'harassment' | 'sexual' | 'scam' | 'underage' | 'offline' | 'other';

export type PublicProfile = Pick<Profile,
  'id' | 'name' | 'age' | 'city' | 'gender' | 'identity_text' | 'pronouns' | 'avatar' | 'photo' |
  'role' | 'company' | 'interests' | 'prompt' | 'building_toward' | 'intention'> & {
  /** Their selfie was checked against their photo by the HardLaunch team. */
  verified?: boolean;
};

export interface Reason { title: string; text: string }

export interface Match {
  profile: PublicProfile;
  score: number | null;
  score_label: string;
  reasons: Reason[];
  explore: Reason;
  shared_interests: string[];
  icebreaker: string;
  can_chat: boolean;
  can_unmatch: boolean;
  meet_status: 'not_yet' | 'waiting' | 'mutual';
  /** When this introduction fades if nobody acts, and why; null once people are talking. */
  expires_at: string | null;
  expires_reason: 'pending' | 'hello' | null;
}

export interface UnmatchPolicy {
  limit: number;
  remaining: number;
  used: number;
  window_hours: number;
  next_available_at: string | null;
}

export interface Wavelength {
  style: string;
  name: string;
  title: string;
  text: string;
  partner: string;
  strengths: string[];
  core_value: string;
  note: string;
}

export interface MatchesView {
  matches: Match[];
  /** When this city's next weekly introductions arrive. */
  next_drop_at: string | null;
  unmatch_policy: UnmatchPolicy;
  active_match_count: number;
  wavelength: Wavelength | null;
}

export interface Message { id: string; sender_id: string; text: string; sent_at: string }

export interface Conversation {
  id: string;
  other: PublicProfile;
  messages: Message[];
  can_send: boolean;
  unmatched: boolean;
  is_active_match: boolean;
  unavailable_reason: string;
}

export interface Question { id: number; text: string; options: string[]; chapter: string }

export interface AppConfig {
  cities: string[];
  genders: Record<string, string>;
  preferences: Record<string, string>;
  intentions: string[];
  interests: string[];
  avatars: string[];
  quiz_intention: string;
  prompts: Record<string, string>;
  chapters: string[];
  questions: Question[];
}

/** Events on the live connection (backend/app/routers/realtime.py). */
export type LiveEvent =
  | { type: 'message'; conversation_id: string; message: Message }
  | { type: 'matches' }
  /** Sent by the app itself after (re)connecting: anything may have changed meanwhile. */
  | { type: 'resync' };
