/** Friendly times for drops and fading introductions, in the person's own time zone. */

export function dropLabel(iso: string | null | undefined) {
  if (!iso) return '';
  const date = new Date(iso);
  const day = date.toLocaleDateString(undefined, { weekday: 'long' });
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: date.getMinutes() ? '2-digit' : undefined });
  return `${day}, ${time}`;
}

/** "3 days", "tomorrow", "5 hours", "less than an hour". */
export function timeLeft(iso: string, now = Date.now()) {
  const hours = (new Date(iso).getTime() - now) / 3_600_000;
  if (hours < 1) return 'less than an hour';
  if (hours < 24) return `${Math.floor(hours)} hour${Math.floor(hours) === 1 ? '' : 's'}`;
  if (hours < 48) return 'a day';
  return `${Math.floor(hours / 24)} days`;
}

export function fadeNote(expiresAt: string | null, reason: 'pending' | 'hello' | null, name: string) {
  if (!expiresAt || !reason) return '';
  const left = timeLeft(expiresAt);
  return reason === 'pending'
    ? `Fades in ${left} unless you both say you’d like to meet.`
    : `Say hello to ${name} within ${left}, or this match fades.`;
}
