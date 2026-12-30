/** The HardLaunch API client. Every call carries the signed-in person's token. */

import { API_URL } from './config';
import type { AppConfig, Conversation, MatchesView, Profile, SessionView, Step, ReportReason } from './types';

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields: Record<string, string> = {},
              public body: Record<string, unknown> = {}) {
    super(message);
  }
}

type Options = { method?: string; body?: unknown; form?: FormData };

let tokenSource: () => Promise<string | null> = async () => null;

/** The auth provider registers how to get a fresh token (Supabase refreshes it). */
export function setTokenSource(source: () => Promise<string | null>) {
  tokenSource = source;
}

/** The current token, for the live connection. */
export function currentToken() {
  return tokenSource();
}

async function request<T>(path: string, { method = 'GET', body, form }: Options = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = await tokenSource();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(API_URL + path, {
      method, headers, body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
  } catch {
    throw new ApiError(0, 'Could not reach HardLaunch. Check your connection and try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof data.detail === 'string' ? data.detail
      : Array.isArray(data.detail) ? 'Some details need another look.' : 'Something went wrong. Please try again.';
    throw new ApiError(response.status, detail, data.fields ?? {}, data);
  }
  return data as T;
}

export const api = {
  config: () => request<AppConfig>('/v1/config'),
  devToken: (subject: string) =>
    request<{ access_token: string }>('/v1/auth/dev-token', { method: 'POST', body: { subject } }),

  me: () => request<SessionView>('/v1/me'),
  createMe: () => request<SessionView>('/v1/me', { method: 'POST' }),
  saveDraft: (profile: Profile, step: Step, question_index = 0, confirm_type_change = false) =>
    request<SessionView>('/v1/me/draft', { method: 'PUT', body: { profile, step, question_index, confirm_type_change } }),
  complete: (profile: Profile, confirm_type_change = false) =>
    request<SessionView>('/v1/me/complete', { method: 'POST', body: { profile, confirm_type_change } }),
  deleteMe: () => request<{ deleted_id: string }>('/v1/me/delete', { method: 'POST', body: { confirm: true } }),
  uploadPhoto: (form: FormData) => request<SessionView>('/v1/me/photo', { method: 'PUT', form }),
  removePhoto: () => request<SessionView>('/v1/me/photo', { method: 'DELETE' }),

  addPushToken: (token: string, platform: string) =>
    request<void>('/v1/me/push-tokens', { method: 'POST', body: { token, platform } }),
  removePushToken: (token: string) =>
    request<void>('/v1/me/push-tokens/remove', { method: 'POST', body: { token } }),

  matches: () => request<MatchesView>('/v1/matches'),
  meet: (id: string) => request<MatchesView>(`/v1/matches/${encodeURIComponent(id)}/meet`, { method: 'POST' }),
  unmatch: (id: string) => request<MatchesView>(`/v1/matches/${encodeURIComponent(id)}/unmatch`,
    { method: 'POST', body: { confirm: true, reason: 'did_not_vibe' } }),
  block: (id: string, report: boolean, reason?: ReportReason, details?: string) =>
    request<MatchesView>(`/v1/matches/${encodeURIComponent(id)}/block`,
      { method: 'POST', body: { confirm: true, report, reason: reason ?? 'other', details: details ?? '' } }),

  startVerification: () => request<{ id: number; pose: string }>('/v1/me/verification', { method: 'POST' }),
  submitSelfie: (id: number, form: FormData) => request<SessionView>(`/v1/me/verification/${id}`, { method: 'PUT', form }),

  conversations: () => request<Conversation[]>('/v1/conversations'),
  conversation: (id: string) => request<Conversation>(`/v1/conversations/${encodeURIComponent(id)}`),
  startConversation: (other_id: string) =>
    request<Conversation>('/v1/conversations', { method: 'POST', body: { other_id } }),
  send: (id: string, text: string) =>
    request<Conversation>(`/v1/conversations/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text } }),
};

/** Photo links from local development storage are relative to the API. */
export function mediaUrl(photo: string) {
  return photo.startsWith('/') ? API_URL + photo : photo;
}
