import { teamInitials } from '../../shared/format.js';
import type {
  HeadToHeadMatch,
  League,
  Match,
  MatchCommentaryItem,
  MatchEvent,
  MatchStatus,
  StandingsRow,
  Team,
  TeamFormMatch,
} from '../../shared/types.js';
import { buildFallbackStatistics, computeMatchProbabilities } from '../analytics.js';
import { PREMIER_LEAGUE_CLUBS, PREMIER_LEAGUE_META, type PremierLeagueClub } from '../data/catalog.js';
import type { FootballProvider, LeadersResult, StandingsResult } from './types.js';

const FIRST_NAMES = [
  'Bukayo', 'Cole', 'Mohamed', 'Erling', 'Bruno', 'Declan', 'Phil', 'Alexander',
  'Ollie', 'Son', 'Jarrod', 'Eberechi', 'Anthony', 'Martin', 'Dominic', 'Morgan',
  'Kaoru', 'Matheus', 'Liam', 'Bryan',
];

const LAST_NAMES = [
  'Saka', 'Palmer', 'Salah', 'Haaland', 'Fernandes', 'Rice', 'Foden', 'Isak',
  'Watkins', 'Heung-min', 'Bowen', 'Eze', 'Gordon', 'Odegaard', 'Solanke', 'Rogers',
  'Mitoma', 'Cunha', 'Delap', 'Mbeumo',
];

const REFEREES = [
  'Michael Oliver',
  'Anthony Taylor',
  'Chris Kavanagh',
  'Simon Hooper',
  'Craig Pawson',
  'Robert Jones',
  'Stuart Attwell',
  'Peter Bankes',
];

export function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: T[]): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function seasonFor(dateISO: string): number {
  const year = Number(dateISO.slice(0, 4));
  const month = Number(dateISO.slice(5, 7));
  return month >= 7 ? year : year - 1;
}

function addDaysUTC(dateISO: string, days: number): string {
  const date = new Date(`${dateISO}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function makeTeam(club: PremierLeagueClub): Team {
  return {
    id: club.id,
    name: club.name,
    shortName: teamInitials(club.name),
  };
}

export function premierLeagueInfo(dateISO = new Date().toISOString().slice(0, 10)): League {
  return {
    id: PREMIER_LEAGUE_META.id,
    name: PREMIER_LEAGUE_META.name,
    country: PREMIER_LEAGUE_META.country,
    code: PREMIER_LEAGUE_META.code,
    season: seasonFor(dateISO),
  };
}

function playerName(rng: () => number): string {
  return `${pick(rng, FIRST_NAMES)[0]}. ${pick(rng, LAST_NAMES)}`;
}

function goalCount(rng: () => number): number {
  const roll = rng();
  if (roll < 0.19) return 0;
  if (roll < 0.50) return 1;
  if (roll < 0.77) return 2;
  if (roll < 0.92) return 3;
  return 4;
}

function goalMinutes(rng: () => number, count: number): number[] {
  const minutes = new Set<number>();
  let guard = 0;
  while (minutes.size < count && guard < 40) {
    minutes.add(3 + Math.floor(rng() * 87));
    guard += 1;
  }
  return [...minutes].sort((a, b) => a - b);
}

function buildMatchFromKickoff(
  homeClub: PremierLeagueClub,
  awayClub: PremierLeagueClub,
  dateISO: string,
  kickoffISO: string,
  rng: () => number,
  now: Date,
  roundNumber: number,
): Match {
  const home = makeTeam(homeClub);
  const away = makeTeam(awayClub);
  const elapsed = (now.getTime() - Date.parse(kickoffISO)) / 60000;

  const homeGoals = goalMinutes(rng, goalCount(rng));
  const awayGoals = goalMinutes(rng, goalCount(rng));

  let status: MatchStatus = 'scheduled';
  let statusShort = 'NS';
  let minute: number | null = null;
  let displayMinute = -1;

  if (elapsed >= 105) {
    status = 'finished';
    statusShort = 'FT';
    displayMinute = 90;
  } else if (elapsed >= 60) {
    status = 'live';
    minute = Math.min(90, Math.max(46, Math.floor(elapsed - 15)));
    statusShort = `${minute}'`;
    displayMinute = minute;
  } else if (elapsed >= 45) {
    status = 'live';
    minute = 45;
    statusShort = 'HT';
    displayMinute = 45;
  } else if (elapsed >= 0) {
    status = 'live';
    minute = Math.max(1, Math.floor(elapsed));
    statusShort = `${minute}'`;
    displayMinute = minute;
  }

  const scoreHome = displayMinute < 0 ? null : homeGoals.filter((m) => m <= displayMinute).length;
  const scoreAway = displayMinute < 0 ? null : awayGoals.filter((m) => m <= displayMinute).length;
  const halfHome = displayMinute < 45 ? null : homeGoals.filter((m) => m <= 45).length;
  const halfAway = displayMinute < 45 ? null : awayGoals.filter((m) => m <= 45).length;

  const events: MatchEvent[] = [];
  if (displayMinute >= 0) {
    for (const [index, goalMinute] of homeGoals.entries()) {
      if (goalMinute > displayMinute) continue;
      const scorer = playerName(rng);
      const assist = rng() < 0.72 ? playerName(rng) : undefined;
      events.push({
        id: `${home.id}-g${index}`,
        minute: goalMinute,
        type: 'goal',
        teamId: home.id,
        player: scorer,
        assist: assist && assist !== scorer ? assist : undefined,
        detail: rng() < 0.12 ? 'Penalty' : 'Normal Goal',
      });
    }
    for (const [index, goalMinute] of awayGoals.entries()) {
      if (goalMinute > displayMinute) continue;
      const scorer = playerName(rng);
      const assist = rng() < 0.72 ? playerName(rng) : undefined;
      events.push({
        id: `${away.id}-g${index}`,
        minute: goalMinute,
        type: 'goal',
        teamId: away.id,
        player: scorer,
        assist: assist && assist !== scorer ? assist : undefined,
        detail: rng() < 0.12 ? 'Penalty' : 'Normal Goal',
      });
    }
    const cardCount = 1 + Math.floor(rng() * 4);
    for (let i = 0; i < cardCount; i += 1) {
      const cardMinute = 8 + Math.floor(rng() * 78);
      if (cardMinute > displayMinute) continue;
      const isHome = rng() < 0.5;
      events.push({
        id: `card-${home.id}-${away.id}-${i}`,
        minute: cardMinute,
        type: 'yellow',
        teamId: isHome ? home.id : away.id,
        player: playerName(rng),
        detail: 'Yellow Card',
      });
    }
    events.sort((a, b) => a.minute - b.minute);
  }

  return {
    id: `${PREMIER_LEAGUE_META.id}_${dateISO}_${home.id}_${away.id}`,
    league: premierLeagueInfo(dateISO),
    home,
    away,
    kickoff: kickoffISO,
    status,
    statusShort,
    minute,
    score: { home: scoreHome, away: scoreAway, halftime: { home: halfHome, away: halfAway } },
    venue: homeClub.venue,
    round: `Regular Season - ${roundNumber}`,
    referee: pick(rng, REFEREES),
    events,
  };
}

export function generateMatchesForDate(dateISO: string, now: Date = new Date()): Match[] {
  const rng = mulberry32(hashString(`${PREMIER_LEAGUE_META.id}:${dateISO}`));
  const pool = shuffle(PREMIER_LEAGUE_CLUBS, rng);
  const count = Math.min(PREMIER_LEAGUE_META.perDay, Math.floor(pool.length / 2));
  const roundNumber = 1 + (hashString(dateISO) % 38);
  const matches: Match[] = [];

  for (let i = 0; i < count; i += 1) {
    const homeClub = pool[i * 2];
    const awayClub = pool[i * 2 + 1];
    const slot = PREMIER_LEAGUE_META.slots[i % PREMIER_LEAGUE_META.slots.length];
    const kickoffISO = `${dateISO}T${slot}:00.000Z`;
    matches.push(buildMatchFromKickoff(homeClub, awayClub, dateISO, kickoffISO, rng, now, roundNumber));
  }

  return matches;
}

/**
 * Generates a realistic Premier League window around `now` with Past, Live, and Upcoming matches.
 */
export function generatePremierLeagueMatches(now: Date = new Date()): Match[] {
  const todayISO = now.toISOString().slice(0, 10);
  const matches: Match[] = [];

  for (let offset = -3; offset <= 3; offset += 1) {
    const dayISO = addDaysUTC(todayISO, offset);
    if (offset !== 0) {
      matches.push(...generateMatchesForDate(dayISO, now));
      continue;
    }

    // For today, ensure deterministic fixtures include active live matches regardless of UTC hour.
    const rng = mulberry32(hashString(`${PREMIER_LEAGUE_META.id}:${dayISO}`));
    const pool = shuffle(PREMIER_LEAGUE_CLUBS, rng);
    const roundNumber = 1 + (hashString(dayISO) % 38);
    const count = 4;

    for (let i = 0; i < count; i += 1) {
      const homeClub = pool[i * 2];
      const awayClub = pool[i * 2 + 1];
      let kickoffISO: string;
      if (i === 0) {
        // 64' live match
        kickoffISO = new Date(now.getTime() - 79 * 60_000).toISOString();
      } else if (i === 1) {
        // 28' live match
        kickoffISO = new Date(now.getTime() - 28 * 60_000).toISOString();
      } else if (i === 2) {
        // Finished earlier today
        kickoffISO = new Date(now.getTime() - 150 * 60_000).toISOString();
      } else {
        // Upcoming later today
        kickoffISO = new Date(now.getTime() + 140 * 60_000).toISOString();
      }
      matches.push(buildMatchFromKickoff(homeClub, awayClub, dayISO, kickoffISO, rng, now, roundNumber));
    }
  }

  return matches;
}

export function enrichDemoMatch(match: Match): Match {
  const probabilities = computeMatchProbabilities(match);
  const { statistics, statsType } = buildFallbackStatistics(match);
  const rng = mulberry32(hashString(`detail:${match.id}`));

  const makeRecent = (club: Team): TeamFormMatch[] => {
    const clubMeta = PREMIER_LEAGUE_CLUBS.find((c) => c.id === club.id);
    const others = shuffle(
      PREMIER_LEAGUE_CLUBS.filter((c) => c.id !== club.id),
      rng,
    ).slice(0, 5);
    return others.map((opp, idx) => {
      const dateISO = addDaysUTC(match.kickoff.slice(0, 10), -(idx + 1) * 5);
      const isHome = idx % 2 === 0;
      const homeC = isHome ? (clubMeta ?? opp) : opp;
      const awayC = isHome ? opp : (clubMeta ?? opp);
      const sim = buildMatchFromKickoff(
        homeC,
        awayC,
        dateISO,
        `${dateISO}T15:00:00.000Z`,
        mulberry32(hashString(`match:${homeC.id}:${awayC.id}:${dateISO}`)),
        new Date('2099-01-01T00:00:00Z'),
        1 + idx,
      );
      const hg = sim.score.home ?? 0;
      const ag = sim.score.away ?? 0;
      const gf = isHome ? hg : ag;
      const ga = isHome ? ag : hg;
      const result: 'W' | 'D' | 'L' = gf > ga ? 'W' : gf < ga ? 'L' : 'D';
      return {
        id: sim.id,
        date: dateISO,
        result,
        homeAway: isHome ? 'H' : 'A',
        opponentName: opp.name,
        opponentShort: teamInitials(opp.name),
        score: `${hg}-${ag}`,
        competition: 'Premier League',
      };
    });
  };

  const homeMeta = PREMIER_LEAGUE_CLUBS.find((c) => c.id === match.home.id);
  const awayMeta = PREMIER_LEAGUE_CLUBS.find((c) => c.id === match.away.id);
  const h2hMatches: HeadToHeadMatch[] =
    homeMeta && awayMeta
      ? Array.from({ length: 3 }, (_, idx) => {
          const dateISO = addDaysUTC(match.kickoff.slice(0, 10), -(idx + 1) * 140);
          const homeFirst = idx % 2 === 0;
          const hClub = homeFirst ? homeMeta : awayMeta;
          const aClub = homeFirst ? awayMeta : homeMeta;
          const sim = buildMatchFromKickoff(
            hClub,
            aClub,
            dateISO,
            `${dateISO}T15:00:00.000Z`,
            mulberry32(hashString(`match:${hClub.id}:${aClub.id}:${dateISO}`)),
            new Date('2099-01-01T00:00:00Z'),
            1 + idx,
          );
          return {
            id: sim.id,
            date: dateISO,
            homeName: sim.home.name,
            homeShort: sim.home.shortName,
            homeScore: sim.score.home ?? 0,
            awayName: sim.away.name,
            awayShort: sim.away.shortName,
            awayScore: sim.score.away ?? 0,
            competition: 'Premier League',
          };
        })
      : [];

  const commentary: MatchCommentaryItem[] =
    match.status === 'scheduled'
      ? []
      : match.events.length > 0
        ? [...match.events]
            .reverse()
            .map((ev) => ({
              id: `comm-${ev.id}`,
              minute: `${ev.minute}'`,
              text:
                ev.type === 'goal'
                  ? `Goal! ${ev.player} scores for ${ev.teamId === match.home.id ? match.home.name : match.away.name}.`
                  : `${ev.detail ?? 'Event'} — ${ev.player}.`,
              teamName: ev.teamId === match.home.id ? match.home.name : match.away.name,
            }))
        : [{ id: 'comm-ko', minute: "1'", text: 'Match underway at the stadium.' }];

  return {
    ...match,
    probabilities,
    statistics,
    statsType,
    form: {
      home: { teamId: match.home.id, teamName: match.home.name, recent: makeRecent(match.home) },
      away: { teamId: match.away.id, teamName: match.away.name, recent: makeRecent(match.away) },
    },
    headToHead: {
      summary: 'Recent Premier League meetings',
      matches: h2hMatches,
    },
    leaders:
      match.status === 'scheduled'
        ? undefined
        : {
            home: {
              teamId: match.home.id,
              teamName: match.home.name,
              items: [
                {
                  category: 'Total Shots',
                  player: playerName(rng),
                  position: 'F',
                  statValue: String(2 + Math.floor(rng() * 4)),
                  statLabel: 'SHOT',
                  summary: '2 SOG',
                },
                {
                  category: 'Accurate Passes',
                  player: playerName(rng),
                  position: 'M',
                  statValue: String(38 + Math.floor(rng() * 35)),
                  statLabel: 'ACPASS',
                  summary: '91% completion',
                },
              ],
            },
            away: {
              teamId: match.away.id,
              teamName: match.away.name,
              items: [
                {
                  category: 'Total Shots',
                  player: playerName(rng),
                  position: 'F',
                  statValue: String(1 + Math.floor(rng() * 4)),
                  statLabel: 'SHOT',
                  summary: '1 SOG',
                },
                {
                  category: 'Accurate Passes',
                  player: playerName(rng),
                  position: 'M',
                  statValue: String(34 + Math.floor(rng() * 30)),
                  statLabel: 'ACPASS',
                  summary: '88% completion',
                },
              ],
            },
          },
    commentary: commentary.length > 0 ? commentary : undefined,
  };
}

export function findDemoMatch(id: string, now: Date = new Date()): Match | null {
  const fromWindow = generatePremierLeagueMatches(now).find((match) => match.id === id);
  if (fromWindow) return enrichDemoMatch(fromWindow);

  const parts = id.split('_');
  if (parts.length !== 4) return null;
  const [leagueId, dateISO, homeIdStr, awayIdStr] = parts;
  if (Number(leagueId) !== PREMIER_LEAGUE_META.id || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return null;

  const found = generateMatchesForDate(dateISO, now).find((match) => match.id === id);
  if (found) return enrichDemoMatch(found);

  const homeClub = PREMIER_LEAGUE_CLUBS.find((c) => c.id === Number(homeIdStr));
  const awayClub = PREMIER_LEAGUE_CLUBS.find((c) => c.id === Number(awayIdStr));
  if (!homeClub || !awayClub || homeClub.id === awayClub.id) return null;

  const synthesized = buildMatchFromKickoff(
    homeClub,
    awayClub,
    dateISO,
    `${dateISO}T15:00:00.000Z`,
    mulberry32(hashString(`match:${homeClub.id}:${awayClub.id}:${dateISO}`)),
    now,
    1 + (hashString(dateISO) % 38),
  );
  return enrichDemoMatch(synthesized);
}

export function generateDemoStandings(dateISO = new Date().toISOString().slice(0, 10)): StandingsResult {
  const rng = mulberry32(hashString(`standings:pl:${seasonFor(dateISO)}`));

  const raw: StandingsRow[] = PREMIER_LEAGUE_CLUBS.map((club) => {
    const team = makeTeam(club);
    const played = 20 + Math.floor(rng() * 6);
    const won = Math.floor(rng() * (played - 2));
    const drawn = Math.floor(rng() * (played - won + 1));
    const lost = played - won - drawn;
    const goalsFor = won * 2 + drawn + Math.floor(rng() * 14);
    const goalsAgainst = lost * 2 + drawn + Math.floor(rng() * 12);
    const form = Array.from({ length: 5 }, () => {
      const roll = rng();
      return roll < 0.45 ? 'W' : roll < 0.75 ? 'D' : 'L';
    });
    return {
      position: 0,
      team,
      played,
      won,
      drawn,
      lost,
      goalsFor,
      goalsAgainst,
      goalDiff: goalsFor - goalsAgainst,
      points: won * 3 + drawn,
      form,
    };
  });

  raw.sort((a, b) => b.points - a.points || b.goalDiff - a.goalDiff || b.goalsFor - a.goalsFor);
  const rows = raw.map((row, index) => {
    const position = index + 1;
    let qualification: string | undefined;
    if (position <= 4) qualification = 'Champions League';
    else if (position === 5) qualification = 'Europa League';
    else if (position >= 18) qualification = 'Relegation';
    return { ...row, position, qualification };
  });

  return { league: premierLeagueInfo(dateISO), seasonName: 'Demo Premier League', rows };
}

export const demoProvider: FootballProvider = {
  name: 'demo',

  async getMatches() {
    return generatePremierLeagueMatches(new Date());
  },

  async getMatch(id) {
    return findDemoMatch(id, new Date());
  },

  async getStandings() {
    return generateDemoStandings();
  },

  async getLeaders(): Promise<LeadersResult> {
    return {
      league: premierLeagueInfo(),
      seasonName: 'Demo Premier League',
      categories: [
        {
          name: 'Goals',
          players: [
            { rank: 1, name: 'Erling Haaland', teamName: 'Manchester City', value: 14, summary: 'Matches: 14, Goals: 14' },
            { rank: 2, name: 'Mohamed Salah', teamName: 'Liverpool', value: 11, summary: 'Matches: 14, Goals: 11' },
            { rank: 3, name: 'Bukayo Saka', teamName: 'Arsenal', value: 9, summary: 'Matches: 14, Goals: 9' },
          ],
        },
        {
          name: 'Assists',
          players: [
            { rank: 1, name: 'Declan Rice', teamName: 'Arsenal', value: 7, summary: 'Matches: 14, Assists: 7' },
            { rank: 2, name: 'Cole Palmer', teamName: 'Chelsea', value: 6, summary: 'Matches: 14, Assists: 6' },
            { rank: 3, name: 'Bruno Fernandes', teamName: 'Manchester United', value: 5, summary: 'Matches: 14, Assists: 5' },
          ],
        },
      ],
    };
  },
};
