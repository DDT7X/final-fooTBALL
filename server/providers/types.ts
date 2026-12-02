import type { League, Match, ProviderName, StandingsRow } from '../../shared/types.js';

export interface StandingsResult {
  league: League;
  seasonName?: string;
  rows: StandingsRow[];
}

export interface FootballProvider {
  name: ProviderName;
  /** Returns Premier League fixtures covering past results, live matches, and upcoming fixtures. */
  getMatches(): Promise<Match[]>;
  /** Returns a single Premier League match enriched with probabilities, statistics, events and lineups. */
  getMatch(id: string): Promise<Match | null>;
  /** Returns the current Premier League standings table. */
  getStandings(): Promise<StandingsResult>;
}
