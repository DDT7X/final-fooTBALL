import type { League, Match, ProviderName, SeasonLeaderCategory, StandingsRow } from '../../shared/types.js';

export interface StandingsResult {
  league: League;
  seasonName?: string;
  rows: StandingsRow[];
}

export interface LeadersResult {
  league: League;
  seasonName?: string;
  categories: SeasonLeaderCategory[];
}

export interface FootballProvider {
  name: ProviderName;
  /** Returns Premier League fixtures covering past results, live matches, and upcoming fixtures. */
  getMatches(): Promise<Match[]>;
  /** Returns a single Premier League match enriched with probabilities, statistics, events and lineups. */
  getMatch(id: string): Promise<Match | null>;
  /** Returns the current Premier League standings table. */
  getStandings(): Promise<StandingsResult>;
  /** Returns Premier League season player leaders (Top Scorers, Assists). */
  getLeaders(): Promise<LeadersResult>;
}
