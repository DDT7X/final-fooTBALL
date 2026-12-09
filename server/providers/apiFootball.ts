import { PREMIER_LEAGUE, PREMIER_LEAGUE_ID } from '../../shared/leagues.js';
import type {
  Match,
  MatchEvent,
  MatchLineup,
  MatchProbabilities,
  MatchStatistic,
  MatchStatus,
  StandingsRow,
  Team,
} from '../../shared/types.js';
import { buildFallbackStatistics, computeMatchProbabilities, statPairPct } from '../analytics.js';
import { cached } from '../cache.js';
import type { FootballProvider, LeadersResult, StandingsResult } from './types.js';

const DEFAULT_BASE_URL = 'https://v3.football.api-sports.io';
const LIVE_TTL_MS = 30_000;
const WINDOW_TTL_MS = 10 * 60_000;
const DETAIL_LIVE_TTL_MS = 30_000;
const DETAIL_FINISHED_TTL_MS = 60 * 60_000;
const PREDICTIONS_TTL_MS = 60 * 60_000;

interface ApiTeam {
  id: number;
  name: string;
  code?: string | null;
  logo?: string | null;
}

interface ApiEvent {
  time: { elapsed: number | null };
  team: { id: number };
  player: { name?: string | null };
  assist?: { name?: string | null };
  type: string;
  detail?: string | null;
}

interface ApiStatisticGroup {
  team: { id: number };
  statistics: Array<{ type: string; value: string | number | null }>;
}

interface ApiLineup {
  team: { id: number };
  formation?: string | null;
  coach?: { name?: string | null };
  startXI?: Array<{ player: { number?: number; name: string; pos?: string } }>;
  substitutes?: Array<{ player: { number?: number; name: string; pos?: string } }>;
}

interface ApiFixture {
  fixture: {
    id: number;
    date: string;
    referee?: string | null;
    status: { short: string; long?: string; elapsed?: number | null };
    venue?: { name?: string | null };
  };
  league: {
    id: number;
    name: string;
    country: string;
    logo?: string | null;
    season?: number;
    round?: string | null;
  };
  teams: { home: ApiTeam; away: ApiTeam };
  goals: { home: number | null; away: number | null };
  score?: { halftime?: { home: number | null; away: number | null } };
  events?: ApiEvent[];
  statistics?: ApiStatisticGroup[];
  lineups?: ApiLineup[];
}

interface ApiPredictionResponse {
  predictions?: {
    winner?: { id?: number | null; name?: string | null; comment?: string | null };
    advice?: string | null;
    goals?: { home?: string | null; away?: string | null };
    percent?: { home?: string | null; draw?: string | null; away?: string | null };
  };
}

let maxAccessibleSeason: number | null = null;
const knownMatchesById = new Map<string, Match>();

function credentials(): { baseUrl: string; headers: Record<string, string> } {
  const key = process.env.FOOTBALL_API_KEY;
  if (!key) throw new Error('FOOTBALL_API_KEY is not configured');
  const host = process.env.FOOTBALL_API_HOST;
  return {
    baseUrl: process.env.FOOTBALL_API_BASE_URL || DEFAULT_BASE_URL,
    headers: host ? { 'x-rapidapi-key': key, 'x-rapidapi-host': host } : { 'x-apisports-key': key },
  };
}

async function apiGet<T>(pathname: string, params: Record<string, string | number | undefined>): Promise<T> {
  const { baseUrl, headers } = credentials();
  const url = new URL(pathname, baseUrl);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
  }

  const response = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
  if (!response.ok) {
    throw new Error(`Football data provider responded with HTTP ${response.status}`);
  }

  const payload = (await response.json()) as { response?: T; errors?: unknown };
  const errors = payload.errors;
  if (Array.isArray(errors) && errors.length > 0) {
    throw new Error(`Football data provider error: ${String(errors[0])}`);
  }
  if (errors && typeof errors === 'object' && !Array.isArray(errors)) {
    const messages = Object.values(errors as Record<string, unknown>).filter(Boolean).map(String);
    if (messages.length > 0) throw new Error(`Football data provider error: ${messages.join('; ')}`);
  }

  return (payload.response ?? ([] as unknown as T)) as T;
}

function mapStatus(short: string): MatchStatus {
  if (['1H', '2H', 'HT', 'ET', 'BT', 'P', 'LIVE', 'INT'].includes(short)) return 'live';
  if (['FT', 'AET', 'PEN'].includes(short)) return 'finished';
  if (['PST', 'CANC', 'ABD', 'SUSP', 'AWD', 'WO'].includes(short)) return 'postponed';
  return 'scheduled';
}

function mapTeam(team: ApiTeam): Team {
  return {
    id: team.id,
    name: team.name,
    shortName: (team.code && team.code.trim()) || team.name.slice(0, 3).toUpperCase(),
    logo: team.logo ?? undefined,
  };
}

function mapEvent(event: ApiEvent, index: number): MatchEvent | null {
  const minute = event.time?.elapsed;
  if (minute === null || minute === undefined) return null;
  const type = event.type.toLowerCase();
  const detail = (event.detail ?? '').toLowerCase();
  let mapped: MatchEvent['type'] | null = null;
  if (type === 'goal') mapped = 'goal';
  else if (type === 'card' && detail.includes('yellow')) mapped = 'yellow';
  else if (type === 'card' && detail.includes('red')) mapped = 'red';
  else if (type === 'subst') mapped = 'sub';
  if (!mapped) return null;
  return {
    id: `${event.team?.id ?? 0}-${minute}-${index}`,
    minute,
    type: mapped,
    teamId: event.team?.id ?? 0,
    player: event.player?.name ?? 'Unknown',
    assist: event.assist?.name ?? undefined,
    detail: event.detail ?? undefined,
  };
}

function mapStatistics(fixture: ApiFixture): MatchStatistic[] | undefined {
  const groups = fixture.statistics ?? [];
  if (groups.length < 2) return undefined;

  const homeGroup = groups.find((g) => g.team.id === fixture.teams.home.id) ?? groups[0];
  const awayGroup = groups.find((g) => g.team.id === fixture.teams.away.id) ?? groups[1];
  const awayByType = new Map(awayGroup.statistics.map((s) => [s.type, s.value]));

  const mapped: MatchStatistic[] = [];
  for (const item of homeGroup.statistics) {
    const rawHome = item.value;
    const rawAway = awayByType.get(item.type);
    if (rawHome === null && (rawAway === null || rawAway === undefined)) continue;

    const homeVal = rawHome ?? 0;
    const awayVal = rawAway ?? 0;
    const { homePct, awayPct } = statPairPct(homeVal, awayVal);
    mapped.push({
      label: item.type,
      home: homeVal,
      away: awayVal,
      homePct,
      awayPct,
    });
  }

  return mapped.length > 0 ? mapped : undefined;
}

function mapLineup(raw?: ApiLineup): MatchLineup | undefined {
  if (!raw) return undefined;
  return {
    teamId: raw.team.id,
    formation: raw.formation ?? undefined,
    coach: raw.coach?.name ?? undefined,
    startXI: (raw.startXI ?? []).map((entry) => ({
      number: entry.player.number,
      name: entry.player.name,
      pos: entry.player.pos,
    })),
    substitutes: (raw.substitutes ?? []).map((entry) => ({
      number: entry.player.number,
      name: entry.player.name,
      pos: entry.player.pos,
    })),
  };
}

function mapFixture(fixture: ApiFixture): Match {
  const statusShort = fixture.fixture.status?.short ?? 'NS';
  const events = (fixture.events ?? [])
    .map(mapEvent)
    .filter((event): event is MatchEvent => event !== null)
    .sort((a, b) => a.minute - b.minute);

  const statistics = mapStatistics(fixture);
  const homeLineup = mapLineup((fixture.lineups ?? []).find((l) => l.team.id === fixture.teams.home.id));
  const awayLineup = mapLineup((fixture.lineups ?? []).find((l) => l.team.id === fixture.teams.away.id));

  return {
    id: String(fixture.fixture.id),
    league: {
      id: fixture.league.id,
      name: fixture.league.name,
      country: fixture.league.country,
      logo: fixture.league.logo ?? undefined,
      season: fixture.league.season,
    },
    home: mapTeam(fixture.teams.home),
    away: mapTeam(fixture.teams.away),
    kickoff: fixture.fixture.date,
    status: mapStatus(statusShort),
    statusShort,
    minute: fixture.fixture.status?.elapsed ?? null,
    score: {
      home: fixture.goals?.home ?? null,
      away: fixture.goals?.away ?? null,
      halftime: {
        home: fixture.score?.halftime?.home ?? null,
        away: fixture.score?.halftime?.away ?? null,
      },
    },
    venue: fixture.fixture.venue?.name ?? undefined,
    round: fixture.league.round ?? undefined,
    referee: fixture.fixture.referee ?? undefined,
    events,
    statistics,
    statsType: statistics ? 'match' : undefined,
    lineups: homeLineup || awayLineup ? { home: homeLineup, away: awayLineup } : undefined,
  };
}

function parsePct(value?: string | null): number | null {
  if (!value) return null;
  const n = Number.parseFloat(value.replace('%', '').trim());
  return Number.isFinite(n) ? Math.round(n) : null;
}

function parseGoalExpectation(value?: string | null): number | null {
  if (!value) return null;
  const n = Number.parseFloat(value.replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? Math.abs(n) : null;
}

function seasonForToday(): number {
  const now = new Date();
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

function addDaysUTC(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function detectFreePlanMaxSeason(error: unknown): number | null {
  if (!(error instanceof Error)) return null;
  const match = error.message.match(/try from (\d{4}) to (\d{4})/i);
  return match ? Number(match[2]) : null;
}

async function fetchPredictions(fixtureId: string, baseMatch: Match): Promise<MatchProbabilities | null> {
  try {
    return await cached(`pl:predictions:${fixtureId}`, PREDICTIONS_TTL_MS, async () => {
      const items = await apiGet<ApiPredictionResponse[]>('/predictions', { fixture: fixtureId });
      const pred = items[0]?.predictions;
      if (!pred?.percent) return null;

      const homeWin = parsePct(pred.percent.home);
      const draw = parsePct(pred.percent.draw);
      const awayWin = parsePct(pred.percent.away);
      if (homeWin === null || draw === null || awayWin === null) return null;

      const modelFallback = computeMatchProbabilities(baseMatch);
      const xgHome = parseGoalExpectation(pred.goals?.home) ?? modelFallback.expectedGoals.home;
      const xgAway = parseGoalExpectation(pred.goals?.away) ?? modelFallback.expectedGoals.away;

      return {
        homeWin,
        draw,
        awayWin,
        over25: modelFallback.over25,
        btts: modelFallback.btts,
        expectedGoals: { home: Number(xgHome.toFixed(2)), away: Number(xgAway.toFixed(2)) },
        advice: pred.advice ?? modelFallback.advice,
        source: 'api-football',
      };
    });
  } catch {
    return null;
  }
}

export const apiFootballProvider: FootballProvider = {
  name: 'api-football',

  async getMatches() {
    const today = addDaysUTC(0);
    const from = addDaysUTC(-14);
    const to = addDaysUTC(21);

    const liveFixtures = await cached(`pl:live:${today}`, LIVE_TTL_MS, async () => {
      try {
        const fixtures = await apiGet<ApiFixture[]>('/fixtures', { league: PREMIER_LEAGUE_ID, live: 'all' });
        return fixtures.map(mapFixture);
      } catch {
        return [] as Match[];
      }
    });

    const windowFixtures = await cached(`pl:window:${today}`, WINDOW_TTL_MS, async () => {
      const candidates = maxAccessibleSeason
        ? [maxAccessibleSeason]
        : Array.from(new Set([seasonForToday(), seasonForToday() - 1, 2024]));
      let lastError: unknown = null;

      for (let idx = 0; idx < candidates.length; idx += 1) {
        const season = candidates[idx];
        try {
          // Only use date range if the season matches the current calendar year window;
          // historical seasons (e.g. free plan 2024) fetch the season directly in 1 call.
          if (season >= seasonForToday() - 1) {
            const windowed = await apiGet<ApiFixture[]>('/fixtures', {
              league: PREMIER_LEAGUE_ID,
              season,
              from,
              to,
            });
            if (windowed.length > 0) return windowed.map(mapFixture);
          }

          const allSeason = await apiGet<ApiFixture[]>('/fixtures', {
            league: PREMIER_LEAGUE_ID,
            season,
          });
          if (allSeason.length > 0) {
            const mapped = allSeason.map(mapFixture);
            const upcoming = mapped
              .filter((m) => m.status === 'scheduled')
              .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff))
              .slice(0, 20);
            const past = mapped
              .filter((m) => m.status === 'finished')
              .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff))
              .slice(0, 30);
            return [...upcoming, ...past];
          }
        } catch (err) {
          lastError = err;
          const cap = detectFreePlanMaxSeason(err);
          if (cap && cap < season) {
            maxAccessibleSeason = cap;
            if (!candidates.includes(cap)) candidates.push(cap);
            // Skip intermediate seasons above the plan cap to avoid burning rate limits.
            while (idx + 1 < candidates.length && candidates[idx + 1] > cap) {
              idx += 1;
            }
          }
        }
      }

      if (liveFixtures.length > 0) return [];
      if (lastError) throw lastError;
      return [] as Match[];
    });

    const byId = new Map<string, Match>();
    for (const match of windowFixtures) {
      if (match.league.id === PREMIER_LEAGUE_ID) {
        byId.set(match.id, match);
        knownMatchesById.set(match.id, match);
      }
    }
    for (const match of liveFixtures) {
      if (match.league.id === PREMIER_LEAGUE_ID) {
        byId.set(match.id, match);
        knownMatchesById.set(match.id, match);
      }
    }
    return [...byId.values()];
  },

  async getMatch(id) {
    const cachedKnown = knownMatchesById.get(id);
    const ttl = cachedKnown?.status === 'finished' ? DETAIL_FINISHED_TTL_MS : DETAIL_LIVE_TTL_MS;

    let match: Match | null = null;
    try {
      match = await cached(`pl:fixture:${id}`, ttl, async () => {
        const fixtures = await apiGet<ApiFixture[]>('/fixtures', { id });
        const fixture = fixtures[0];
        if (!fixture || fixture.league.id !== PREMIER_LEAGUE_ID) return null;
        return mapFixture(fixture);
      });
    } catch (error) {
      if (cachedKnown) {
        match = cachedKnown;
      } else {
        throw error;
      }
    }

    if (!match) return null;
    knownMatchesById.set(match.id, match);

    const apiProbabilities = match.status === 'live' ? null : await fetchPredictions(id, match);
    const probabilities =
      match.status === 'live'
        ? computeMatchProbabilities(match)
        : (apiProbabilities ?? computeMatchProbabilities(match));

    if (match.statistics && match.statistics.length > 0) {
      return {
        ...match,
        probabilities,
        statsType: 'match',
      };
    }

    const fallback = buildFallbackStatistics(match);
    return {
      ...match,
      probabilities,
      statistics: fallback.statistics,
      statsType: fallback.statsType,
    };
  },

  async getStandings(): Promise<StandingsResult> {
    interface ApiStandingsResponse {
      league: {
        id: number;
        name: string;
        country: string;
        logo?: string | null;
        season?: number;
        standings?: Array<
          Array<{
            rank: number;
            team: ApiTeam;
            points: number;
            goalsDiff?: number;
            description?: string | null;
            form?: string | null;
            all: { played: number; win: number; draw: number; lose: number; goals: { for: number; against: number } };
          }>
        >;
      };
    }

    const season = maxAccessibleSeason ?? 2024;
    return cached(`pl:standings:${season}`, 30 * 60_000, async () => {
      const data = await apiGet<ApiStandingsResponse[]>('/standings', {
        league: PREMIER_LEAGUE_ID,
        season,
      });
      const first = data[0];
      const table = first?.league.standings?.[0] ?? [];
      const rows: StandingsRow[] = table.map((entry) => ({
        position: entry.rank,
        team: mapTeam(entry.team),
        played: entry.all.played,
        won: entry.all.win,
        drawn: entry.all.draw,
        lost: entry.all.lose,
        goalsFor: entry.all.goals.for,
        goalsAgainst: entry.all.goals.against,
        goalDiff: entry.goalsDiff ?? entry.all.goals.for - entry.all.goals.against,
        points: entry.points,
        qualification: entry.description ?? undefined,
        form: (entry.form ?? '')
          .split('')
          .filter((letter) => ['W', 'D', 'L'].includes(letter))
          .slice(-5),
      }));
      return {
        league: first
          ? {
              id: first.league.id,
              name: first.league.name,
              country: first.league.country,
              logo: first.league.logo ?? undefined,
              season: first.league.season,
            }
          : PREMIER_LEAGUE,
        rows,
      };
    });
  },

  async getLeaders(): Promise<LeadersResult> {
    return {
      league: PREMIER_LEAGUE,
      categories: [],
    };
  },
};
