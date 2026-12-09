import { PREMIER_LEAGUE, PREMIER_LEAGUE_ID } from '../../shared/leagues.js';
import type {
  HeadToHeadMatch,
  HeadToHeadSummary,
  League,
  Match,
  MatchCommentaryItem,
  MatchEvent,
  MatchLeaderItem,
  MatchLineup,
  MatchProbabilities,
  MatchStatistic,
  MatchStatus,
  MatchTeamLeaders,
  StandingsRow,
  Team,
  TeamFormMatch,
  TeamFormSummary,
} from '../../shared/types.js';
import { buildFallbackStatistics, computeMatchProbabilities, statPairPct } from '../analytics.js';
import { cached } from '../cache.js';
import type { FootballProvider, LeadersResult, StandingsResult } from './types.js';

const SCOREBOARD_URL = 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard';
const SUMMARY_URL = 'https://site.web.api.espn.com/apis/site/v2/sports/soccer/eng.1/summary';
const STANDINGS_URL = 'https://site.api.espn.com/apis/v2/sports/soccer/eng.1/standings';
const LEADERS_URL = 'https://site.web.api.espn.com/apis/site/v2/sports/soccer/eng.1/statistics';

const LIVE_TTL_MS = 25_000;
const CALENDAR_DAY_TTL_MS = 10 * 60_000;
const SUMMARY_PRE_TTL_MS = 5 * 60_000;
const SUMMARY_FINISHED_TTL_MS = 60 * 60_000;
const STANDINGS_TTL_MS = 5 * 60_000;

interface EspnTeam {
  id?: string;
  displayName?: string;
  shortDisplayName?: string;
  abbreviation?: string;
  logo?: string;
  logos?: Array<{ href?: string }>;
}

interface EspnCompetitor {
  id?: string;
  homeAway?: 'home' | 'away';
  score?: string;
  team?: EspnTeam;
}

interface EspnDetail {
  type?: { id?: string; text?: string };
  clock?: { value?: number; displayValue?: string };
  team?: { id?: string };
  scoringPlay?: boolean;
  redCard?: boolean;
  yellowCard?: boolean;
  penaltyKick?: boolean;
  ownGoal?: boolean;
  athletesInvolved?: Array<{ displayName?: string; shortName?: string }>;
}

interface EspnStatus {
  clock?: number;
  displayClock?: string;
  period?: number;
  type?: {
    id?: string;
    name?: string;
    state?: 'pre' | 'in' | 'post';
    completed?: boolean;
    description?: string;
    detail?: string;
    shortDetail?: string;
  };
}

interface EspnCompetition {
  id?: string;
  date?: string;
  venue?: { fullName?: string };
  competitors?: EspnCompetitor[];
  details?: EspnDetail[];
  status?: EspnStatus;
}

interface EspnEvent {
  id: string;
  date: string;
  name?: string;
  season?: { year?: number; displayName?: string };
  week?: { number?: number; text?: string };
  status?: EspnStatus;
  competitions?: EspnCompetition[];
}

interface EspnScoreboard {
  leagues?: Array<{
    name?: string;
    abbreviation?: string;
    season?: { year?: number };
    calendar?: string[];
    logos?: Array<{ href?: string }>;
  }>;
  events?: EspnEvent[];
}

interface EspnBoxscoreTeam {
  team?: { id?: string; displayName?: string };
  statistics?: Array<{ name?: string; displayValue?: string; label?: string }>;
}

interface EspnRosterEntry {
  starter?: boolean;
  jersey?: string;
  athlete?: { displayName?: string; shortName?: string };
  position?: { abbreviation?: string };
}

interface EspnRoster {
  team?: { id?: string };
  formation?: string;
  roster?: EspnRosterEntry[];
}

interface EspnOddsEntry {
  moneyline?: {
    home?: { close?: { odds?: string }; open?: { odds?: string } };
    draw?: { close?: { odds?: string }; open?: { odds?: string } };
    away?: { close?: { odds?: string }; open?: { odds?: string } };
  };
}

interface EspnLastFiveTeam {
  team?: { id?: string; displayName?: string };
  events?: Array<{
    id?: string;
    atVs?: string;
    gameDate?: string;
    score?: string;
    gameResult?: string;
    leagueAbbreviation?: string;
    opponent?: {
      displayName?: string;
      abbreviation?: string;
      logo?: string;
      logos?: Array<{ href?: string }>;
    };
  }>;
}

interface EspnSeasonSeries {
  summary?: string;
  events?: Array<{
    id?: string;
    date?: string;
    competitionName?: string;
    competitors?: Array<{
      homeAway?: 'home' | 'away';
      score?: string;
      team?: { displayName?: string; abbreviation?: string };
    }>;
  }>;
}

interface EspnLeaderTeam {
  team?: { id?: string; displayName?: string };
  leaders?: Array<{
    displayName?: string;
    leaders?: Array<{
      athlete?: {
        displayName?: string;
        position?: { abbreviation?: string };
      };
      mainStat?: { value?: string; label?: string };
      summary?: string;
    }>;
  }>;
}

interface EspnCommentaryEntry {
  sequence?: number;
  time?: { value?: number; displayValue?: string };
  text?: string;
  play?: {
    id?: string;
    team?: { displayName?: string };
  };
}

interface EspnSummary {
  header?: {
    league?: { name?: string; season?: number };
    competitions?: EspnCompetition[];
  };
  gameInfo?: {
    venue?: { fullName?: string };
    officials?: Array<{ displayName?: string }>;
  };
  boxscore?: {
    teams?: EspnBoxscoreTeam[];
  };
  rosters?: EspnRoster[];
  odds?: EspnOddsEntry[];
  lastFiveGames?: EspnLastFiveTeam[];
  seasonseries?: EspnSeasonSeries[];
  leaders?: EspnLeaderTeam[];
  commentary?: EspnCommentaryEntry[];
  keyEvents?: Array<{
    id?: string;
    type?: { text?: string; type?: string };
    clock?: { value?: number; displayValue?: string };
    team?: { id?: string };
    scoringPlay?: boolean;
    yellowCard?: boolean;
    redCard?: boolean;
    participants?: Array<{ athlete?: { displayName?: string; shortName?: string } }>;
  }>;
}

const STAT_META: Array<{ key: string; label: string; kind?: 'pct' | 'ratioPct' | 'num' }> = [
  { key: 'possessionPct', label: 'Ball Possession', kind: 'pct' },
  { key: 'totalShots', label: 'Total Shots', kind: 'num' },
  { key: 'shotsOnTarget', label: 'Shots on Target', kind: 'num' },
  { key: 'blockedShots', label: 'Blocked Shots', kind: 'num' },
  { key: 'wonCorners', label: 'Corner Kicks', kind: 'num' },
  { key: 'totalPasses', label: 'Total Passes', kind: 'num' },
  { key: 'accuratePasses', label: 'Accurate Passes', kind: 'num' },
  { key: 'passPct', label: 'Pass Accuracy', kind: 'ratioPct' },
  { key: 'foulsCommitted', label: 'Fouls', kind: 'num' },
  { key: 'offsides', label: 'Offsides', kind: 'num' },
  { key: 'saves', label: 'Goalkeeper Saves', kind: 'num' },
  { key: 'totalTackles', label: 'Tackles', kind: 'num' },
  { key: 'interceptions', label: 'Interceptions', kind: 'num' },
  { key: 'yellowCards', label: 'Yellow Cards', kind: 'num' },
  { key: 'redCards', label: 'Red Cards', kind: 'num' },
];

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    throw new Error(`ESPN Premier League feed responded with HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

function parseMinute(displayClock?: string, seconds?: number): number | null {
  if (displayClock) {
    const match = displayClock.match(/\d+/);
    if (match) return Number(match[0]);
  }
  if (typeof seconds === 'number' && seconds > 0) {
    return Math.max(1, Math.round(seconds / 60));
  }
  return null;
}

function mapStatus(status?: EspnStatus): { status: MatchStatus; statusShort: string; minute: number | null } {
  const name = status?.type?.name ?? '';
  const state = status?.type?.state;
  const shortDetail = status?.type?.shortDetail ?? '';

  if (name.includes('POSTPONED') || name.includes('CANCELED')) {
    return { status: 'postponed', statusShort: 'PST', minute: null };
  }
  if (state === 'in') {
    if (name.includes('HALFTIME') || shortDetail === 'HT') {
      return { status: 'live', statusShort: 'HT', minute: 45 };
    }
    const minute = parseMinute(status?.displayClock, status?.clock);
    return {
      status: 'live',
      statusShort: minute ? `${minute}'` : (shortDetail || 'LIVE'),
      minute,
    };
  }
  if (state === 'post' || status?.type?.completed) {
    return { status: 'finished', statusShort: 'FT', minute: 90 };
  }
  return { status: 'scheduled', statusShort: 'NS', minute: null };
}

function mapTeam(comp?: EspnCompetitor): Team {
  const team = comp?.team;
  const name = team?.displayName ?? team?.shortDisplayName ?? 'Team';
  const id = Number(comp?.id ?? team?.id ?? 0);
  const shortName = team?.abbreviation?.trim() || name.slice(0, 3).toUpperCase();
  const logo = team?.logo || team?.logos?.[0]?.href;
  return { id, name, shortName, logo };
}

function mapDetailEvents(details: EspnDetail[] | undefined, homeId: number): MatchEvent[] {
  if (!details?.length) return [];
  const events: MatchEvent[] = [];

  for (const [index, d] of details.entries()) {
    let type: MatchEvent['type'] | null = null;
    if (d.scoringPlay) type = 'goal';
    else if (d.redCard) type = 'red';
    else if (d.yellowCard) type = 'yellow';
    if (!type) continue;

    const minute = parseMinute(d.clock?.displayValue, d.clock?.value) ?? 1;
    const player = d.athletesInvolved?.[0]?.displayName ?? d.athletesInvolved?.[0]?.shortName ?? 'Player';
    const detail = d.penaltyKick
      ? 'Penalty'
      : d.ownGoal
        ? 'Own Goal'
        : d.type?.text;

    events.push({
      id: `d-${index}-${minute}`,
      minute,
      type,
      teamId: Number(d.team?.id ?? homeId),
      player,
      detail,
    });
  }

  return events.sort((a, b) => a.minute - b.minute);
}

function mapEvent(ev: EspnEvent, leagueInfo: League): Match | null {
  const comp = ev.competitions?.[0];
  const competitors = comp?.competitors ?? [];
  const homeComp = competitors.find((c) => c.homeAway === 'home') ?? competitors[0];
  const awayComp = competitors.find((c) => c.homeAway === 'away') ?? competitors[1];
  if (!homeComp || !awayComp) return null;

  const home = mapTeam(homeComp);
  const away = mapTeam(awayComp);
  const { status, statusShort, minute } = mapStatus(ev.status ?? comp?.status);
  const started = status === 'live' || status === 'finished';

  const parseScore = (raw?: string): number | null => {
    if (!started || raw === undefined) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  };

  return {
    id: String(ev.id),
    league: {
      ...leagueInfo,
      season: ev.season?.year ?? leagueInfo.season,
    },
    home,
    away,
    kickoff: ev.date ?? comp?.date ?? new Date().toISOString(),
    status,
    statusShort,
    minute,
    score: {
      home: parseScore(homeComp.score),
      away: parseScore(awayComp.score),
      halftime: { home: null, away: null },
    },
    venue: comp?.venue?.fullName,
    round: ev.week?.text || (ev.week?.number ? `Matchweek ${ev.week.number}` : undefined),
    events: mapDetailEvents(comp?.details, home.id),
  };
}

function americanToImplied(oddsStr?: string): number | null {
  if (!oddsStr) return null;
  const trimmed = oddsStr.trim().toUpperCase();
  if (trimmed === 'EVEN' || trimmed === 'EV') return 0.5;
  const val = Number(trimmed);
  if (!Number.isFinite(val) || val === 0) return null;
  return val > 0 ? 100 / (val + 100) : Math.abs(val) / (Math.abs(val) + 100);
}

function normalizeTriple(a: number, b: number, c: number): [number, number, number] {
  const sum = a + b + c || 1;
  const raw = [(a / sum) * 100, (b / sum) * 100, (c / sum) * 100];
  const floored = raw.map((v) => Math.floor(v));
  const rem = 100 - (floored[0] + floored[1] + floored[2]);
  const order = raw.map((v, i) => ({ i, frac: v - floored[i] })).sort((x, y) => y.frac - x.frac);
  for (let i = 0; i < rem; i += 1) floored[order[i % 3].i] += 1;
  return [floored[0], floored[1], floored[2]];
}

function buildOddsProbabilities(summary: EspnSummary, match: Match): MatchProbabilities {
  const model = computeMatchProbabilities(match);
  if (match.status === 'live') return model;

  const ml = summary.odds?.[0]?.moneyline;
  const pH = americanToImplied(ml?.home?.close?.odds ?? ml?.home?.open?.odds);
  const pD = americanToImplied(ml?.draw?.close?.odds ?? ml?.draw?.open?.odds);
  const pA = americanToImplied(ml?.away?.close?.odds ?? ml?.away?.open?.odds);

  if (pH === null || pD === null || pA === null) return model;

  const [homeWin, draw, awayWin] = normalizeTriple(pH, pD, pA);
  let advice = `${match.home.shortName} or Draw`;
  if (homeWin >= 52) advice = `${match.home.name} Win`;
  else if (awayWin >= 52) advice = `${match.away.name} Win`;
  else if (awayWin > homeWin + 8) advice = `${match.away.shortName} or Draw`;
  else if (draw >= 32 && Math.abs(homeWin - awayWin) <= 8) advice = 'Tight contest — Draw / Double Chance';

  return {
    ...model,
    homeWin,
    draw,
    awayWin,
    advice,
    source: 'espn-odds',
  };
}

function formatStatValue(raw: string | undefined, kind?: 'pct' | 'ratioPct' | 'num'): string | number {
  if (!raw) return 0;
  const num = Number.parseFloat(raw);
  if (!Number.isFinite(num)) return raw;
  if (kind === 'pct') return `${Number(num.toFixed(1))}%`;
  if (kind === 'ratioPct') {
    const pct = num <= 1 ? Math.round(num * 100) : Math.round(num);
    return `${pct}%`;
  }
  return Number.isInteger(num) ? num : Number(num.toFixed(1));
}

function extractBoxscoreStatistics(summary: EspnSummary, homeId: number): MatchStatistic[] | undefined {
  const teams = summary.boxscore?.teams ?? [];
  if (teams.length < 2) return undefined;

  const homeGroup = teams.find((t) => Number(t.team?.id) === homeId) ?? teams[0];
  const awayGroup = teams.find((t) => t !== homeGroup) ?? teams[1];
  const homeMap = new Map((homeGroup.statistics ?? []).map((s) => [s.name ?? '', s.displayValue ?? '0']));
  const awayMap = new Map((awayGroup.statistics ?? []).map((s) => [s.name ?? '', s.displayValue ?? '0']));

  const stats: MatchStatistic[] = [];
  for (const meta of STAT_META) {
    if (!homeMap.has(meta.key) && !awayMap.has(meta.key)) continue;
    const homeVal = formatStatValue(homeMap.get(meta.key), meta.kind);
    const awayVal = formatStatValue(awayMap.get(meta.key), meta.kind);
    const { homePct, awayPct } = statPairPct(homeVal, awayVal);
    stats.push({
      label: meta.label,
      home: homeVal,
      away: awayVal,
      homePct,
      awayPct,
    });
  }

  return stats.length > 0 ? stats : undefined;
}

function extractLineups(summary: EspnSummary, homeId: number, awayId: number): Match['lineups'] | undefined {
  const rosters = summary.rosters ?? [];
  if (rosters.length === 0) return undefined;

  const mapRoster = (entry?: EspnRoster): MatchLineup | undefined => {
    if (!entry?.roster?.length) return undefined;
    const players = entry.roster;
    return {
      teamId: Number(entry.team?.id ?? 0),
      formation: entry.formation,
      startXI: players
        .filter((p) => p.starter)
        .map((p) => ({
          number: p.jersey ? Number(p.jersey) : undefined,
          name: p.athlete?.displayName ?? p.athlete?.shortName ?? 'Player',
          pos: p.position?.abbreviation,
        })),
      substitutes: players
        .filter((p) => !p.starter)
        .map((p) => ({
          number: p.jersey ? Number(p.jersey) : undefined,
          name: p.athlete?.displayName ?? p.athlete?.shortName ?? 'Player',
          pos: p.position?.abbreviation,
        })),
    };
  };

  const homeRoster = mapRoster(rosters.find((r) => Number(r.team?.id) === homeId) ?? rosters[0]);
  const awayRoster = mapRoster(rosters.find((r) => Number(r.team?.id) === awayId) ?? rosters[1]);
  return homeRoster || awayRoster ? { home: homeRoster, away: awayRoster } : undefined;
}

function extractKeyEvents(summary: EspnSummary, homeId: number): MatchEvent[] {
  const headerDetails = summary.header?.competitions?.[0]?.details;
  if (headerDetails?.length) {
    return mapDetailEvents(headerDetails, homeId);
  }

  const events: MatchEvent[] = [];
  for (const [index, ev] of (summary.keyEvents ?? []).entries()) {
    const rawType = ev.type?.type?.toLowerCase() ?? '';
    let type: MatchEvent['type'] | null = null;
    if (ev.scoringPlay || rawType.includes('goal')) type = 'goal';
    else if (ev.redCard || rawType.includes('red-card')) type = 'red';
    else if (ev.yellowCard || rawType.includes('yellow-card')) type = 'yellow';
    else if (rawType.includes('substitution')) type = 'sub';
    if (!type) continue;

    const minute = parseMinute(ev.clock?.displayValue, ev.clock?.value) ?? 1;
    const player = ev.participants?.[0]?.athlete?.displayName ?? ev.participants?.[0]?.athlete?.shortName ?? 'Player';
    events.push({
      id: ev.id ?? `ke-${index}`,
      minute,
      type,
      teamId: Number(ev.team?.id ?? homeId),
      player,
      detail: ev.type?.text,
    });
  }
  return events.sort((a, b) => a.minute - b.minute);
}

function extractForm(summary: EspnSummary, homeId: number, awayId: number): Match['form'] | undefined {
  const entries = summary.lastFiveGames ?? [];
  if (entries.length === 0) return undefined;

  const mapTeamForm = (entry?: EspnLastFiveTeam): TeamFormSummary | undefined => {
    if (!entry?.events?.length) return undefined;
    const recent: TeamFormMatch[] = entry.events.slice(0, 5).map((ev, index) => {
      const rawRes = (ev.gameResult ?? 'D').toUpperCase();
      const result: 'W' | 'D' | 'L' = rawRes === 'W' ? 'W' : rawRes === 'L' ? 'L' : 'D';
      const oppName = ev.opponent?.displayName ?? 'Opponent';
      return {
        id: ev.id ?? `form-${index}`,
        date: ev.gameDate ?? '',
        result,
        homeAway: ev.atVs === '@' ? 'A' : 'H',
        opponentName: oppName,
        opponentShort: ev.opponent?.abbreviation ?? oppName.slice(0, 3).toUpperCase(),
        opponentLogo: ev.opponent?.logos?.[0]?.href ?? ev.opponent?.logo,
        score: ev.score ?? '–',
        competition: ev.leagueAbbreviation,
      };
    });
    return {
      teamId: Number(entry.team?.id ?? 0),
      teamName: entry.team?.displayName ?? 'Team',
      recent,
    };
  };

  const homeEntry = entries.find((e) => Number(e.team?.id) === homeId) ?? entries[0];
  const awayEntry = entries.find((e) => Number(e.team?.id) === awayId) ?? entries[1];
  const home = mapTeamForm(homeEntry);
  const away = mapTeamForm(awayEntry);
  return home || away ? { home, away } : undefined;
}

function extractHeadToHead(summary: EspnSummary): HeadToHeadSummary | undefined {
  const series = summary.seasonseries?.[0];
  if (!series?.events?.length) return undefined;

  const matches: HeadToHeadMatch[] = [];
  for (const [index, ev] of series.events.slice(0, 6).entries()) {
    const comps = ev.competitors ?? [];
    const homeComp = comps.find((c) => c.homeAway === 'home') ?? comps[0];
    const awayComp = comps.find((c) => c.homeAway === 'away') ?? comps[1];
    if (!homeComp || !awayComp) continue;
    matches.push({
      id: ev.id ?? `h2h-${index}`,
      date: ev.date ?? '',
      homeName: homeComp.team?.displayName ?? 'Home',
      homeShort: homeComp.team?.abbreviation ?? 'HOM',
      homeScore: Number(homeComp.score ?? 0),
      awayName: awayComp.team?.displayName ?? 'Away',
      awayShort: awayComp.team?.abbreviation ?? 'AWY',
      awayScore: Number(awayComp.score ?? 0),
      competition: ev.competitionName,
    });
  }

  if (matches.length === 0) return undefined;
  return {
    summary: series.summary ?? `Last ${matches.length} meetings`,
    matches,
  };
}

function extractLeaders(summary: EspnSummary, homeId: number, awayId: number): Match['leaders'] | undefined {
  const entries = summary.leaders ?? [];
  if (entries.length === 0) return undefined;

  const mapLeaderGroup = (entry?: EspnLeaderTeam): MatchTeamLeaders | undefined => {
    if (!entry?.leaders?.length) return undefined;
    const items: MatchLeaderItem[] = [];
    for (const cat of entry.leaders) {
      const top = cat.leaders?.[0];
      if (!top?.athlete?.displayName) continue;
      items.push({
        category: cat.displayName ?? 'Stat',
        player: top.athlete.displayName,
        position: top.athlete.position?.abbreviation,
        statValue: top.mainStat?.value ?? '0',
        statLabel: top.mainStat?.label ?? '',
        summary: top.summary,
      });
    }
    if (items.length === 0) return undefined;
    return {
      teamId: Number(entry.team?.id ?? 0),
      teamName: entry.team?.displayName ?? 'Team',
      items,
    };
  };

  const home = mapLeaderGroup(entries.find((e) => Number(e.team?.id) === homeId) ?? entries[0]);
  const away = mapLeaderGroup(entries.find((e) => Number(e.team?.id) === awayId) ?? entries[1]);
  return home || away ? { home, away } : undefined;
}

function extractCommentary(summary: EspnSummary): MatchCommentaryItem[] | undefined {
  const raw = summary.commentary ?? [];
  if (raw.length === 0) return undefined;

  const items: MatchCommentaryItem[] = [];
  let prevText = '';
  for (let i = raw.length - 1; i >= 0; i -= 1) {
    const entry = raw[i];
    const text = entry.text?.trim();
    if (!text || text === prevText) continue;
    prevText = text;
    items.push({
      id: `${entry.sequence ?? i}-${entry.play?.id ?? 'c'}`,
      minute: entry.time?.displayValue?.trim() || '•',
      text,
      teamName: entry.play?.team?.displayName,
    });
    if (items.length >= 40) break;
  }

  return items.length > 0 ? items : undefined;
}

const knownMatches = new Map<string, Match>();

export const espnProvider: FootballProvider = {
  name: 'espn',

  async getMatches() {
    const baseBoard = await cached('espn:pl:scoreboard:default', LIVE_TTL_MS, () =>
      fetchJson<EspnScoreboard>(SCOREBOARD_URL),
    );

    const leagueMeta = baseBoard.leagues?.[0];
    const leagueInfo: League = {
      ...PREMIER_LEAGUE,
      logo: leagueMeta?.logos?.[0]?.href,
      season: leagueMeta?.season?.year,
    };

    const today = new Date().toISOString().slice(0, 10);
    const calendarDates = Array.from(
      new Set((leagueMeta?.calendar ?? []).map((entry) => entry.slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))),
    ).sort();

    const pastDates = calendarDates.filter((d) => d < today).slice(-4);
    const nextDates = calendarDates.filter((d) => d > today).slice(0, 4);
    const extraDates = [...pastDates, ...nextDates];

    const extraBoards = await Promise.all(
      extraDates.map((day) =>
        cached(`espn:pl:scoreboard:${day}`, CALENDAR_DAY_TTL_MS, () =>
          fetchJson<EspnScoreboard>(`${SCOREBOARD_URL}?dates=${day.replace(/-/g, '')}`),
        ).catch(() => ({ events: [] }) as EspnScoreboard),
      ),
    );

    const byId = new Map<string, Match>();
    for (const board of [baseBoard, ...extraBoards]) {
      for (const ev of board.events ?? []) {
        const mapped = mapEvent(ev, leagueInfo);
        if (!mapped) continue;
        byId.set(mapped.id, mapped);
        knownMatches.set(mapped.id, mapped);
      }
    }

    return [...byId.values()];
  },

  async getMatch(id) {
    let baseMatch = knownMatches.get(id);
    if (!baseMatch && knownMatches.size === 0) {
      await this.getMatches().catch(() => []);
      baseMatch = knownMatches.get(id);
    }

    const summaryTtl =
      baseMatch?.status === 'finished'
        ? SUMMARY_FINISHED_TTL_MS
        : baseMatch?.status === 'live'
          ? LIVE_TTL_MS
          : SUMMARY_PRE_TTL_MS;

    const summary = await cached(`espn:pl:summary:${id}`, summaryTtl, () =>
      fetchJson<EspnSummary>(`${SUMMARY_URL}?event=${encodeURIComponent(id)}`),
    ).catch(() => null);

    if (!summary && !baseMatch) return null;

    if (!baseMatch && summary?.header?.competitions?.[0]) {
      const comp = summary.header.competitions[0];
      const fakeEvent: EspnEvent = {
        id,
        date: comp.date ?? new Date().toISOString(),
        status: comp.status,
        competitions: [comp],
      };
      baseMatch = mapEvent(fakeEvent, PREMIER_LEAGUE) ?? undefined;
    }

    if (!baseMatch) return null;

    const comp = summary?.header?.competitions?.[0];
    const { status, statusShort, minute } = comp?.status
      ? mapStatus(comp.status)
      : { status: baseMatch.status, statusShort: baseMatch.statusShort, minute: baseMatch.minute };

    const homeComp = comp?.competitors?.find((c) => c.homeAway === 'home');
    const awayComp = comp?.competitors?.find((c) => c.homeAway === 'away');
    const started = status === 'live' || status === 'finished';

    const merged: Match = {
      ...baseMatch,
      league: {
        ...baseMatch.league,
        id: PREMIER_LEAGUE_ID,
        name: summary?.header?.league?.name ?? baseMatch.league.name,
      },
      status,
      statusShort,
      minute,
      score: {
        home: started && homeComp?.score !== undefined ? Number(homeComp.score) : baseMatch.score.home,
        away: started && awayComp?.score !== undefined ? Number(awayComp.score) : baseMatch.score.away,
        halftime: baseMatch.score.halftime,
      },
      venue: summary?.gameInfo?.venue?.fullName ?? baseMatch.venue,
      referee: summary?.gameInfo?.officials?.[0]?.displayName ?? baseMatch.referee,
      events: summary ? extractKeyEvents(summary, baseMatch.home.id) : baseMatch.events,
      lineups: summary ? extractLineups(summary, baseMatch.home.id, baseMatch.away.id) : baseMatch.lineups,
      form: summary ? extractForm(summary, baseMatch.home.id, baseMatch.away.id) : baseMatch.form,
      headToHead: summary ? extractHeadToHead(summary) : baseMatch.headToHead,
      leaders: summary ? extractLeaders(summary, baseMatch.home.id, baseMatch.away.id) : baseMatch.leaders,
      commentary: summary ? extractCommentary(summary) : baseMatch.commentary,
    };

    const probabilities = summary ? buildOddsProbabilities(summary, merged) : computeMatchProbabilities(merged);
    const realStats = summary ? extractBoxscoreStatistics(summary, merged.home.id) : undefined;

    if (realStats && realStats.length > 0) {
      return {
        ...merged,
        probabilities,
        statistics: realStats,
        statsType: 'match',
      };
    }

    const fallbackStats = buildFallbackStatistics(merged);
    return {
      ...merged,
      probabilities,
      statistics: fallbackStats.statistics,
      statsType: fallbackStats.statsType,
    };
  },

  async getStandings(): Promise<StandingsResult> {
    interface EspnStandingsResponse {
      children?: Array<{
        name?: string;
        standings?: {
          season?: number;
          entries?: Array<{
            team?: EspnTeam;
            note?: { description?: string };
            stats?: Array<{ name?: string; value?: number }>;
          }>;
        };
      }>;
    }

    return cached('espn:pl:standings', STANDINGS_TTL_MS, async () => {
      const payload = await fetchJson<EspnStandingsResponse>(STANDINGS_URL);
      const child = payload.children?.[0];
      const entries = child?.standings?.entries ?? [];

      const rows: StandingsRow[] = entries
        .map((entry, idx) => {
          const statMap = new Map((entry.stats ?? []).map((s) => [s.name ?? '', Number(s.value ?? 0)]));
          const team = entry.team;
          const name = team?.displayName ?? team?.shortDisplayName ?? 'Team';
          const goalsFor = statMap.get('pointsFor') ?? 0;
          const goalsAgainst = statMap.get('pointsAgainst') ?? 0;
          return {
            position: statMap.get('rank') || idx + 1,
            team: {
              id: Number(team?.id ?? idx + 1),
              name,
              shortName: team?.abbreviation?.trim() || name.slice(0, 3).toUpperCase(),
              logo: team?.logos?.[0]?.href ?? team?.logo,
            },
            played: statMap.get('gamesPlayed') ?? 0,
            won: statMap.get('wins') ?? 0,
            drawn: statMap.get('ties') ?? 0,
            lost: statMap.get('losses') ?? 0,
            goalsFor,
            goalsAgainst,
            goalDiff: statMap.get('pointDifferential') ?? goalsFor - goalsAgainst,
            points: statMap.get('points') ?? 0,
            qualification: entry.note?.description,
            form: [],
          };
        })
        .sort((a, b) => a.position - b.position);

      return {
        league: {
          ...PREMIER_LEAGUE,
          season: child?.standings?.season,
        },
        seasonName: child?.name,
        rows,
      };
    });
  },

  async getLeaders(): Promise<LeadersResult> {
    interface EspnLeadersResponse {
      season?: { displayName?: string; year?: number };
      stats?: Array<{
        displayName?: string;
        leaders?: Array<{
          value?: number;
          displayValue?: string;
          athlete?: {
            displayName?: string;
            team?: { displayName?: string; logos?: Array<{ href?: string }> };
          };
        }>;
      }>;
    }

    return cached('espn:pl:leaders', STANDINGS_TTL_MS, async () => {
      const payload = await fetchJson<EspnLeadersResponse>(LEADERS_URL);
      const categories = (payload.stats ?? []).slice(0, 4).map((cat) => ({
        name: cat.displayName ?? 'Leaders',
        players: (cat.leaders ?? []).slice(0, 15).map((entry, idx) => ({
          rank: idx + 1,
          name: entry.athlete?.displayName ?? 'Player',
          teamName: entry.athlete?.team?.displayName,
          teamLogo: entry.athlete?.team?.logos?.[0]?.href,
          value: Number(entry.value ?? 0),
          summary: entry.displayValue ?? '',
        })),
      }));

      return {
        league: {
          ...PREMIER_LEAGUE,
          season: payload.season?.year,
        },
        seasonName: payload.season?.displayName,
        categories,
      };
    });
  },
};
