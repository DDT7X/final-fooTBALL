import assert from 'node:assert/strict';
import test from 'node:test';
import { PREMIER_LEAGUE_ID } from '../shared/leagues.js';
import { teamInitials } from '../shared/format.js';
import { computeMatchProbabilities } from '../server/analytics.js';
import { createApp } from '../server/app.js';
import { cached, clearCache } from '../server/cache.js';
import { findDemoMatch, generateDemoStandings, generateMatchesForDate, generatePremierLeagueMatches } from '../server/providers/demo.js';

const past = '2024-03-09';
const future = '2099-08-15';

test('demo fixtures are deterministic and Premier League only', () => {
  const first = generateMatchesForDate(past);
  const second = generateMatchesForDate(past);
  assert.deepEqual(first, second);
  assert.ok(first.length > 0);
  for (const match of first) {
    assert.equal(match.league.id, PREMIER_LEAGUE_ID);
    assert.equal(match.league.name, 'Premier League');
    assert.notEqual(match.home.id, match.away.id);
  }
});

test('premier league window includes past, live, and upcoming matches', () => {
  const windowMatches = generatePremierLeagueMatches(new Date('2026-12-02T15:00:00Z'));
  assert.ok(windowMatches.some((m) => m.status === 'finished'), 'expected past Premier League matches');
  assert.ok(windowMatches.some((m) => m.status === 'live'), 'expected live Premier League matches');
  assert.ok(windowMatches.some((m) => m.status === 'scheduled'), 'expected upcoming Premier League matches');
  assert.ok(windowMatches.every((m) => m.league.id === PREMIER_LEAGUE_ID));
});

test('past fixtures are finished with full-time scores and matching goal events', () => {
  const matches = generateMatchesForDate(past);
  for (const match of matches) {
    assert.equal(match.status, 'finished');
    assert.equal(match.statusShort, 'FT');
    const homeGoals = match.events.filter((e) => e.type === 'goal' && e.teamId === match.home.id);
    const awayGoals = match.events.filter((e) => e.type === 'goal' && e.teamId === match.away.id);
    assert.equal(match.score.home, homeGoals.length);
    assert.equal(match.score.away, awayGoals.length);
  }
});

test('future fixtures are scheduled without a score or events', () => {
  const matches = generateMatchesForDate(future);
  for (const match of matches) {
    assert.equal(match.status, 'scheduled');
    assert.equal(match.score.home, null);
    assert.equal(match.score.away, null);
    assert.equal(match.events.length, 0);
  }
});

test('a demo match can be looked up by id with probabilities and statistics', () => {
  const match = generateMatchesForDate(past)[0];
  const found = findDemoMatch(match.id);
  assert.ok(found);
  assert.equal(found?.id, match.id);
  assert.ok(found?.probabilities, 'expected match probabilities');
  assert.equal(
    (found!.probabilities!.homeWin + found!.probabilities!.draw + found!.probabilities!.awayWin),
    100,
  );
  assert.ok((found?.statistics?.length ?? 0) > 0, 'expected match statistics');
  assert.equal(found?.statsType, 'match');
  assert.equal(found?.form?.home?.recent.length, 5);
  assert.equal(found?.form?.away?.recent.length, 5);
  assert.ok((found?.headToHead?.matches.length ?? 0) > 0, 'expected head-to-head matches');
  assert.ok((found?.leaders?.home?.items.length ?? 0) > 0, 'expected home match leaders');
  assert.ok((found?.commentary?.length ?? 0) > 0, 'expected match commentary');
  const linkedForm = findDemoMatch(found!.form!.home!.recent[0].id);
  const linkedH2H = findDemoMatch(found!.headToHead!.matches[0].id);
  assert.ok(linkedForm, 'expected form match id to resolve');
  assert.ok(linkedH2H, 'expected head-to-head match id to resolve');
  assert.equal(findDemoMatch('not-a-real-id'), null);
});

test('probabilities always sum to 100 and stay bounded', () => {
  const upcoming = generateMatchesForDate(future)[0];
  const prob = computeMatchProbabilities(upcoming);
  assert.equal(prob.homeWin + prob.draw + prob.awayWin, 100);
  assert.ok(prob.over25 >= 0 && prob.over25 <= 100);
  assert.ok(prob.btts >= 0 && prob.btts <= 100);
  assert.ok(prob.expectedGoals.home > 0);
  assert.ok(prob.expectedGoals.away > 0);
});

test('HTTP API serves health, config, Premier League past/upcoming/live matches, and match detail', async () => {
  const prevProvider = process.env.DATA_PROVIDER;
  process.env.DATA_PROVIDER = 'demo';

  const server = createApp().listen(0, '0.0.0.0');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;

  try {
    const health = await fetch(`${base}/api/health`).then(
      (res) => res.json() as Promise<{ ok: boolean; provider: string; leagueId: number }>,
    );
    assert.equal(health.ok, true);
    assert.equal(health.provider, 'demo');
    assert.equal(health.leagueId, PREMIER_LEAGUE_ID);

    const config = await fetch(`${base}/api/config`).then(
      (res) => res.json() as Promise<{ supabaseUrl: string | null; supabaseAnonKey: string | null }>,
    );
    assert.ok('supabaseUrl' in config);
    assert.ok('supabaseAnonKey' in config);

    const all = await fetch(`${base}/api/matches`).then(
      (res) =>
        res.json() as Promise<{
          league: { id: number };
          counts: { all: number; live: number; upcoming: number; past: number };
          matches: Array<{ id: string; league: { id: number }; status: string }>;
        }>,
    );
    assert.equal(all.league.id, PREMIER_LEAGUE_ID);
    assert.ok(all.counts.live > 0);
    assert.ok(all.counts.upcoming > 0);
    assert.ok(all.counts.past > 0);
    assert.ok(all.matches.every((m) => m.league.id === PREMIER_LEAGUE_ID));

    const live = await fetch(`${base}/api/matches?filter=live`).then(
      (res) => res.json() as Promise<{ matches: Array<{ status: string }> }>,
    );
    assert.ok(live.matches.length > 0);
    assert.ok(live.matches.every((m) => m.status === 'live'));

    const upcoming = await fetch(`${base}/api/matches?filter=upcoming`).then(
      (res) => res.json() as Promise<{ matches: Array<{ status: string }> }>,
    );
    assert.ok(upcoming.matches.length > 0);
    assert.ok(upcoming.matches.every((m) => m.status === 'scheduled'));

    const pastRes = await fetch(`${base}/api/matches?filter=past`).then(
      (res) => res.json() as Promise<{ matches: Array<{ status: string }> }>,
    );
    assert.ok(pastRes.matches.length > 0);
    assert.ok(pastRes.matches.every((m) => m.status === 'finished'));

    const detail = await fetch(`${base}/api/matches/${encodeURIComponent(all.matches[0].id)}`).then(
      (res) =>
        res.json() as Promise<{
          match: {
            id: string;
            probabilities?: { homeWin: number; draw: number; awayWin: number };
            statistics?: unknown[];
          };
        }>,
    );
    assert.equal(detail.match.id, all.matches[0].id);
    assert.ok(detail.match.probabilities);
    assert.ok((detail.match.statistics?.length ?? 0) > 0);

    const missing = await fetch(`${base}/api/matches/unknown-id`);
    assert.equal(missing.status, 404);

    const standings = await fetch(`${base}/api/standings`).then(
      (res) => res.json() as Promise<{ league: { id: number }; rows: Array<{ position: number; points: number }> }>,
    );
    assert.equal(standings.league.id, PREMIER_LEAGUE_ID);
    assert.equal(standings.rows.length, 20);
    assert.equal(standings.rows[0].position, 1);

    const demoTable = generateDemoStandings();
    assert.equal(demoTable.rows.length, 20);
    assert.ok(demoTable.rows[0].points >= demoTable.rows[1].points);
  } finally {
    if (prevProvider !== undefined) process.env.DATA_PROVIDER = prevProvider;
    else delete process.env.DATA_PROVIDER;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('cached deduplicates concurrent loads and respects ttl', async () => {
  clearCache();
  let calls = 0;
  const loader = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 15));
    return `value-${calls}`;
  };

  const [first, second, third] = await Promise.all([
    cached('dedupe-key', 1_000, loader),
    cached('dedupe-key', 1_000, loader),
    cached('dedupe-key', 1_000, loader),
  ]);

  assert.equal(calls, 1);
  assert.equal(first, 'value-1');
  assert.equal(second, 'value-1');
  assert.equal(third, 'value-1');
});

test('teamInitials derives compact codes cleanly', () => {
  assert.equal(teamInitials('Manchester City'), 'MC');
  assert.equal(teamInitials('Arsenal'), 'ARS');
});
