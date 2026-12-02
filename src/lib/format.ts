import { teamInitials } from '../../shared/format';
import type { Match } from '../../shared/types';

export function todayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysISO(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function kickoffTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function shortDate(iso: string): string {
  const localDay = new Date(iso);
  const today = todayISO();
  const targetDay = `${localDay.getFullYear()}-${String(localDay.getMonth() + 1).padStart(2, '0')}-${String(localDay.getDate()).padStart(2, '0')}`;
  if (targetDay === today) return 'Today';
  if (targetDay === addDaysISO(today, 1)) return 'Tomorrow';
  if (targetDay === addDaysISO(today, -1)) return 'Yesterday';
  return localDay.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

export function longDate(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

export const initials = teamInitials;

export function badgeHue(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % 360;
  }
  return hash;
}

export function statusText(match: Match): string {
  if (match.status === 'live') {
    if (match.statusShort === 'HT') return 'HT';
    return match.minute ? `${match.minute}'` : 'LIVE';
  }
  if (match.status === 'finished') return 'FT';
  if (match.status === 'postponed') return 'PST';
  return kickoffTime(match.kickoff);
}

export function eventIcon(type: string): string {
  if (type === 'goal') return '⚽';
  if (type === 'yellow') return '🟨';
  if (type === 'red') return '🟥';
  return '↔';
}
