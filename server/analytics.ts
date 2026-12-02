import type { Match, MatchProbabilities, MatchStatistic } from '../shared/types.js';

/** Baseline relative attacking/defensive ratings for Premier League clubs (0.65..1.45). */
const TEAM_RATING_OVERRIDES: Record<string, { attack: number; defense: number; possession: number }> = {
  arsenal: { attack: 1.38, defense: 1.35, possession: 59 },
  liverpool: { attack: 1.42, defense: 1.30, possession: 60 },
  'manchester city': { attack: 1.45, defense: 1.32, possession: 65 },
  chelsea: { attack: 1.24, defense: 1.14, possession: 57 },
  'tottenham hotspur': { attack: 1.22, defense: 1.05, possession: 56 },
  tottenham: { attack: 1.22, defense: 1.05, possession: 56 },
  'aston villa': { attack: 1.20, defense: 1.12, possession: 52 },
  'newcastle united': { attack: 1.20, defense: 1.15, possession: 51 },
  newcastle: { attack: 1.20, defense: 1.15, possession: 51 },
  brighton: { attack: 1.14, defense: 1.06, possession: 57 },
  'manchester united': { attack: 1.12, defense: 1.06, possession: 53 },
  'west ham': { attack: 1.02, defense: 0.96, possession: 47 },
  'west ham united': { attack: 1.02, defense: 0.96, possession: 47 },
  bournemouth: { attack: 1.06, defense: 1.02, possession: 48 },
  fulham: { attack: 1.04, defense: 1.03, possession: 50 },
  brentford: { attack: 1.05, defense: 0.98, possession: 46 },
  'crystal palace': { attack: 0.98, defense: 1.04, possession: 45 },
  'nottingham forest': { attack: 1.05, defense: 1.10, possession: 44 },
  everton: { attack: 0.92, defense: 1.04, possession: 43 },
  wolves: { attack: 0.94, defense: 0.94, possession: 47 },
  wolverhampton: { attack: 0.94, defense: 0.94, possession: 47 },
  leicester: { attack: 0.90, defense: 0.88, possession: 46 },
  ipswich: { attack: 0.86, defense: 0.86, possession: 44 },
  southampton: { attack: 0.84, defense: 0.82, possession: 49 },
};

function hashString(input: string): number {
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

function getTeamProfile(teamName: string): { attack: number; defense: number; possession: number } {
  const normalized = teamName.trim().toLowerCase();
  for (const [key, profile] of Object.entries(TEAM_RATING_OVERRIDES)) {
    if (normalized === key || normalized.includes(key)) {
      return profile;
    }
  }
  const h = hashString(normalized);
  return {
    attack: 0.92 + ((h % 32) / 100),
    defense: 0.92 + (((h >> 5) % 28) / 100),
    possession: 44 + (h % 14),
  };
}

function poissonPmf(k: number, lambda: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let fact = 1;
  for (let i = 2; i <= k; i += 1) fact *= i;
  return (Math.exp(-lambda) * Math.pow(lambda, k)) / fact;
}

function roundToPercentTriple(h: number, d: number, a: number): [number, number, number] {
  const total = h + d + a || 1;
  const raw = [(h / total) * 100, (d / total) * 100, (a / total) * 100];
  const floored = raw.map((v) => Math.floor(v));
  let remainder = 100 - (floored[0] + floored[1] + floored[2]);
  const order = raw
    .map((v, i) => ({ i, frac: v - floored[i] }))
    .sort((x, y) => y.frac - x.frac);
  for (let idx = 0; idx < remainder; idx += 1) {
    floored[order[idx % 3].i] += 1;
  }
  return [floored[0], floored[1], floored[2]];
}

/**
 * Computes Poisson win/draw/loss, BTTS, Over 2.5 goals and xG probabilities.
 * When a match is live, adjusts remaining expected goals for the minutes left and current score.
 */
export function computeMatchProbabilities(match: Match): MatchProbabilities {
  const homeProfile = getTeamProfile(match.home.name);
  const awayProfile = getTeamProfile(match.away.name);

  // League average ~1.52 home goals, ~1.22 away goals in Premier League
  const baseLambdaHome = Number(
    Math.min(2.9, Math.max(0.65, 1.48 * (homeProfile.attack / awayProfile.defense))).toFixed(2),
  );
  const baseLambdaAway = Number(
    Math.min(2.6, Math.max(0.55, 1.18 * (awayProfile.attack / homeProfile.defense))).toFixed(2),
  );

  const isLive = match.status === 'live' && match.score.home !== null && match.score.away !== null;
  const currentHome = isLive ? (match.score.home ?? 0) : 0;
  const currentAway = isLive ? (match.score.away ?? 0) : 0;
  const elapsed = isLive ? Math.min(89, Math.max(1, match.minute ?? 45)) : 0;
  const remainingRatio = isLive ? Math.max(0.04, (90 - elapsed) / 90) : 1;

  const remLambdaHome = baseLambdaHome * remainingRatio;
  const remLambdaAway = baseLambdaAway * remainingRatio;

  let homeWinProb = 0;
  let drawProb = 0;
  let awayWinProb = 0;
  let over25Prob = 0;
  let bttsProb = 0;

  const maxGoals = 8;
  for (let gh = 0; gh <= maxGoals; gh += 1) {
    const ph = poissonPmf(gh, remLambdaHome);
    for (let ga = 0; ga <= maxGoals; ga += 1) {
      const pa = poissonPmf(ga, remLambdaAway);
      const p = ph * pa;
      const finalH = currentHome + gh;
      const finalA = currentAway + ga;
      if (finalH > finalA) homeWinProb += p;
      else if (finalH === finalA) drawProb += p;
      else awayWinProb += p;

      if (finalH + finalA >= 3) over25Prob += p;
      if (finalH >= 1 && finalA >= 1) bttsProb += p;
    }
  }

  const [homeWin, draw, awayWin] = roundToPercentTriple(homeWinProb, drawProb, awayWinProb);
  const over25 = Math.min(98, Math.max(5, Math.round(over25Prob * 100)));
  const btts = Math.min(98, Math.max(5, Math.round(bttsProb * 100)));

  let advice = `${match.home.shortName} or Draw`;
  if (homeWin >= 52) advice = `${match.home.name} Win`;
  else if (awayWin >= 52) advice = `${match.away.name} Win`;
  else if (awayWin > homeWin + 8) advice = `${match.away.shortName} or Draw`;
  else if (draw >= 32 && Math.abs(homeWin - awayWin) <= 8) advice = 'Tight contest — Draw / Double Chance';

  return {
    homeWin,
    draw,
    awayWin,
    over25,
    btts,
    expectedGoals: {
      home: Number((currentHome + remLambdaHome).toFixed(2)),
      away: Number((currentAway + remLambdaAway).toFixed(2)),
    },
    advice,
    source: 'model',
  };
}

export function statPairPct(homeVal: string | number, awayVal: string | number): { homePct: number; awayPct: number } {
  const num = (v: string | number): number => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    const parsed = parseFloat(String(v).replace('%', '').trim());
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const h = Math.max(0, num(homeVal));
  const a = Math.max(0, num(awayVal));
  const sum = h + a;
  if (sum <= 0) return { homePct: 50, awayPct: 50 };
  const homePct = Math.round((h / sum) * 100);
  return { homePct, awayPct: 100 - homePct };
}

function makeStat(label: string, home: string | number, away: string | number): MatchStatistic {
  const { homePct, awayPct } = statPairPct(home, away);
  return { label, home, away, homePct, awayPct };
}

/**
 * Builds coherent match statistics when the match is live/finished and API stats aren't available,
 * or pre-match team averages when the fixture hasn't kicked off yet.
 */
export function buildFallbackStatistics(match: Match): {
  statistics: MatchStatistic[];
  statsType: 'match' | 'pre-match';
} {
  const homeProfile = getTeamProfile(match.home.name);
  const awayProfile = getTeamProfile(match.away.name);

  if (match.status === 'scheduled' || match.status === 'postponed') {
    const homePoss = Math.round((homeProfile.possession / (homeProfile.possession + awayProfile.possession)) * 100);
    const awayPoss = 100 - homePoss;
    const homeAvgGoals = Number((1.48 * homeProfile.attack).toFixed(2));
    const awayAvgGoals = Number((1.18 * awayProfile.attack).toFixed(2));
    const homeAvgConceded = Number((1.22 / homeProfile.defense).toFixed(2));
    const awayAvgConceded = Number((1.35 / awayProfile.defense).toFixed(2));
    const homeShots = Number((11.5 * homeProfile.attack).toFixed(1));
    const awayShots = Number((9.8 * awayProfile.attack).toFixed(1));
    const homeCorners = Number((5.2 * homeProfile.attack).toFixed(1));
    const awayCorners = Number((4.4 * awayProfile.attack).toFixed(1));

    return {
      statsType: 'pre-match',
      statistics: [
        makeStat('Projected Possession', `${homePoss}%`, `${awayPoss}%`),
        makeStat('Projected xG', homeAvgGoals, awayAvgGoals),
        makeStat('Avg Goals Conceded / Match', homeAvgConceded, awayAvgConceded),
        makeStat('Avg Shots / Match', homeShots, awayShots),
        makeStat('Avg Corners / Match', homeCorners, awayCorners),
        makeStat('Attack Rating Index', Math.round(homeProfile.attack * 70), Math.round(awayProfile.attack * 70)),
        makeStat('Defense Rating Index', Math.round(homeProfile.defense * 70), Math.round(awayProfile.defense * 70)),
      ],
    };
  }

  const rng = mulberry32(hashString(`stats:${match.id}:${match.score.home ?? 0}:${match.score.away ?? 0}`));
  const progress = match.status === 'finished' ? 1 : Math.min(1, Math.max(0.15, (match.minute ?? 45) / 90));

  const homeGoals = match.score.home ?? 0;
  const awayGoals = match.score.away ?? 0;
  const basePoss = (homeProfile.possession / (homeProfile.possession + awayProfile.possession)) * 100;
  const homePoss = Math.min(72, Math.max(28, Math.round(basePoss + (rng() - 0.5) * 10)));
  const awayPoss = 100 - homePoss;

  const homeOnTarget = Math.max(homeGoals, homeGoals + Math.round((2 + rng() * 4) * progress));
  const awayOnTarget = Math.max(awayGoals, awayGoals + Math.round((1 + rng() * 4) * progress));
  const homeTotalShots = homeOnTarget + Math.round((3 + rng() * 7) * progress);
  const awayTotalShots = awayOnTarget + Math.round((2 + rng() * 6) * progress);

  const homeXg = Number((homeGoals * 0.62 + homeOnTarget * 0.22 + rng() * 0.45 * progress).toFixed(2));
  const awayXg = Number((awayGoals * 0.62 + awayOnTarget * 0.22 + rng() * 0.40 * progress).toFixed(2));

  const homeCorners = Math.max(1, Math.round((2 + homeTotalShots * 0.35 + rng() * 2) * progress));
  const awayCorners = Math.max(0, Math.round((1 + awayTotalShots * 0.32 + rng() * 2) * progress));

  const homePasses = Math.round((280 + homePoss * 4.5 + rng() * 60) * progress);
  const awayPasses = Math.round((260 + awayPoss * 4.4 + rng() * 60) * progress);
  const homePassAcc = Math.min(93, Math.max(72, Math.round(74 + (homePoss - 35) * 0.35 + rng() * 4)));
  const awayPassAcc = Math.min(92, Math.max(70, Math.round(73 + (awayPoss - 35) * 0.35 + rng() * 4)));

  const homeYellow = match.events.filter((e) => e.type === 'yellow' && e.teamId === match.home.id).length;
  const awayYellow = match.events.filter((e) => e.type === 'yellow' && e.teamId === match.away.id).length;
  const homeFouls = Math.max(homeYellow + 2, Math.round((7 + rng() * 6) * progress));
  const awayFouls = Math.max(awayYellow + 2, Math.round((7 + rng() * 6) * progress));

  return {
    statsType: 'match',
    statistics: [
      makeStat('Ball Possession', `${homePoss}%`, `${awayPoss}%`),
      makeStat('Expected Goals (xG)', homeXg, awayXg),
      makeStat('Total Shots', homeTotalShots, awayTotalShots),
      makeStat('Shots on Target', homeOnTarget, awayOnTarget),
      makeStat('Corner Kicks', homeCorners, awayCorners),
      makeStat('Total Passes', homePasses, awayPasses),
      makeStat('Pass Accuracy', `${homePassAcc}%`, `${awayPassAcc}%`),
      makeStat('Fouls', homeFouls, awayFouls),
      makeStat('Yellow Cards', homeYellow, awayYellow),
    ],
  };
}
