import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PREMIER_LEAGUE, PREMIER_LEAGUE_ID } from '../shared/leagues.js';
import type { Match, MatchStatus } from '../shared/types.js';
import { runFootballAgent } from './agent.js';
import { getProvider } from './providers/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(here, '../client');

type MatchFilter = 'all' | 'live' | 'upcoming' | 'past';

const STATUS_ORDER: Record<MatchStatus, number> = {
  live: 0,
  scheduled: 1,
  finished: 2,
  postponed: 3,
};

function sortMatches(matches: Match[]): Match[] {
  return [...matches].sort((a, b) => {
    const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (statusDiff !== 0) return statusDiff;
    if (a.status === 'finished') {
      return Date.parse(b.kickoff) - Date.parse(a.kickoff);
    }
    return Date.parse(a.kickoff) - Date.parse(b.kickoff);
  });
}

function normalizeFilter(raw: unknown): MatchFilter {
  if (raw === 'live') return 'live';
  if (raw === 'upcoming' || raw === 'scheduled') return 'upcoming';
  if (raw === 'past' || raw === 'finished' || raw === 'results') return 'past';
  return 'all';
}

export function createApp() {
  const app = express();
  const provider = getProvider();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const fail = (res: Response, error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unexpected error';
    res.status(502).json({ error: message, provider: provider.name });
  };

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      provider: provider.name,
      liveData: provider.name !== 'demo',
      leagueId: PREMIER_LEAGUE_ID,
      time: new Date().toISOString(),
    });
  });

  app.get('/api/config', (_req: Request, res: Response) => {
    const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || null;
    const supabaseAnonKey =
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      null;

    res.json({
      supabaseUrl: supabaseUrl && supabaseAnonKey ? supabaseUrl : null,
      supabaseAnonKey: supabaseUrl && supabaseAnonKey ? supabaseAnonKey : null,
    });
  });

  app.get('/api/matches', async (req: Request, res: Response) => {
    try {
      const filter = normalizeFilter(req.query.filter ?? req.query.status);
      const query = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

      const allPremierLeague = (await provider.getMatches()).filter(
        (match) => match.league.id === PREMIER_LEAGUE_ID,
      );

      const counts = {
        all: allPremierLeague.length,
        live: allPremierLeague.filter((m) => m.status === 'live').length,
        upcoming: allPremierLeague.filter((m) => m.status === 'scheduled').length,
        past: allPremierLeague.filter((m) => m.status === 'finished').length,
      };

      let filtered = allPremierLeague;
      if (filter === 'live') filtered = filtered.filter((m) => m.status === 'live');
      else if (filter === 'upcoming') filtered = filtered.filter((m) => m.status === 'scheduled');
      else if (filter === 'past') filtered = filtered.filter((m) => m.status === 'finished');

      if (query) {
        filtered = filtered.filter((match) =>
          [match.home.name, match.away.name, match.round ?? '', match.venue ?? ''].some((value) =>
            value.toLowerCase().includes(query),
          ),
        );
      }

      res.setHeader('Cache-Control', 'no-store');
      const sorted = sortMatches(filtered);
      const league = sorted[0]?.league ?? allPremierLeague[0]?.league ?? PREMIER_LEAGUE;

      res.json({
        provider: provider.name,
        league,
        count: sorted.length,
        counts,
        matches: sorted,
      });
    } catch (error) {
      fail(res, error);
    }
  });

  app.get('/api/matches/:id', async (req: Request, res: Response) => {
    try {
      const rawId = req.params.id;
      const id = Array.isArray(rawId) ? rawId[0] : rawId;
      const match = await provider.getMatch(id);
      if (!match || match.league.id !== PREMIER_LEAGUE_ID) {
        res.status(404).json({ error: 'Premier League match not found', provider: provider.name });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ provider: provider.name, match });
    } catch (error) {
      fail(res, error);
    }
  });

  app.get('/api/standings', async (_req: Request, res: Response) => {
    try {
      const result = await provider.getStandings();
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({
        provider: provider.name,
        league: result.league,
        seasonName: result.seasonName,
        rows: result.rows,
      });
    } catch (error) {
      fail(res, error);
    }
  });

  app.get('/api/leaders', async (_req: Request, res: Response) => {
    try {
      const result = await provider.getLeaders();
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({
        provider: provider.name,
        league: result.league,
        seasonName: result.seasonName,
        categories: result.categories,
      });
    } catch (error) {
      fail(res, error);
    }
  });

  app.post('/api/agent', async (req: Request, res: Response) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      if (!prompt) {
        res.status(400).json({ error: 'A prompt string is required' });
        return;
      }
      const matchId = typeof req.body?.matchId === 'string' ? req.body.matchId : undefined;
      const pathName = typeof req.body?.path === 'string' ? req.body.path : undefined;
      const history = Array.isArray(req.body?.history)
        ? req.body.history
            .filter(
              (h: unknown): h is { role: 'user' | 'agent'; text: string } =>
                Boolean(h && typeof h === 'object' && 'role' in h && 'text' in h),
            )
            .slice(-6)
        : undefined;
      const result = await runFootballAgent(prompt, provider, { matchId, path: pathName, history });
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (error) {
      fail(res, error);
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Unknown API endpoint' });
  });

  if (fs.existsSync(clientDir)) {
    app.use(express.static(clientDir, { index: false, maxAge: '1h' }));
    app.use((req: Request, res: Response, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      res.sendFile(path.join(clientDir, 'index.html'), (error) => {
        if (error) next(error);
      });
    });
  }

  app.use((error: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    const message = error instanceof Error ? error.message : 'Unexpected error';
    res.status(500).json({ error: message });
  });

  return app;
}
