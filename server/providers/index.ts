import { apiFootballProvider } from './apiFootball.js';
import { demoProvider } from './demo.js';
import { espnProvider } from './espn.js';
import type { FootballProvider } from './types.js';

/**
 * Defaults to the zero-cost ESPN Premier League live feed (`eng.1`).
 * Supports explicit `DATA_PROVIDER=demo` or `DATA_PROVIDER=api-football`.
 */
export function getProvider(): FootballProvider {
  const mode = process.env.DATA_PROVIDER?.trim().toLowerCase();
  if (mode === 'demo') return demoProvider;
  if (mode === 'api-football' && process.env.FOOTBALL_API_KEY) return apiFootballProvider;
  return espnProvider;
}

export type { FootballProvider } from './types.js';
