export type MatchStatus = 'scheduled' | 'live' | 'finished' | 'postponed';

export interface Team {
  id: number;
  name: string;
  shortName: string;
  logo?: string;
}

export interface League {
  id: number;
  name: string;
  country: string;
  code?: string;
  logo?: string;
  season?: number;
}

export type MatchEventType = 'goal' | 'yellow' | 'red' | 'sub';

export interface MatchEvent {
  id: string;
  minute: number;
  type: MatchEventType;
  teamId: number;
  player: string;
  assist?: string;
  detail?: string;
}

export interface MatchScore {
  home: number | null;
  away: number | null;
  halftime: { home: number | null; away: number | null };
}

export interface MatchProbabilities {
  homeWin: number;
  draw: number;
  awayWin: number;
  over25: number;
  btts: number;
  expectedGoals: {
    home: number;
    away: number;
  };
  advice?: string;
  source: 'espn-odds' | 'api-football' | 'model';
}

export interface MatchStatistic {
  label: string;
  home: string | number;
  away: string | number;
  homePct?: number;
  awayPct?: number;
}

export interface MatchLineupPlayer {
  number?: number;
  name: string;
  pos?: string;
}

export interface MatchLineup {
  teamId: number;
  formation?: string;
  coach?: string;
  startXI: MatchLineupPlayer[];
  substitutes: MatchLineupPlayer[];
}

export interface TeamFormMatch {
  id: string;
  date: string;
  result: 'W' | 'D' | 'L';
  homeAway: 'H' | 'A';
  opponentName: string;
  opponentShort: string;
  opponentLogo?: string;
  score: string;
  competition?: string;
}

export interface TeamFormSummary {
  teamId: number;
  teamName: string;
  recent: TeamFormMatch[];
}

export interface HeadToHeadMatch {
  id: string;
  date: string;
  homeName: string;
  homeShort: string;
  homeScore: number;
  awayName: string;
  awayShort: string;
  awayScore: number;
  competition?: string;
}

export interface HeadToHeadSummary {
  summary: string;
  matches: HeadToHeadMatch[];
}

export interface MatchLeaderItem {
  category: string;
  player: string;
  position?: string;
  statValue: string;
  statLabel: string;
  summary?: string;
}

export interface MatchTeamLeaders {
  teamId: number;
  teamName: string;
  items: MatchLeaderItem[];
}

export interface MatchCommentaryItem {
  id: string;
  minute: string;
  text: string;
  teamName?: string;
}

export interface Match {
  id: string;
  league: League;
  home: Team;
  away: Team;
  /** ISO-8601 kickoff timestamp (UTC). */
  kickoff: string;
  status: MatchStatus;
  statusShort: string;
  minute: number | null;
  score: MatchScore;
  venue?: string;
  round?: string;
  referee?: string;
  events: MatchEvent[];
  probabilities?: MatchProbabilities;
  statistics?: MatchStatistic[];
  statsType?: 'match' | 'pre-match';
  lineups?: {
    home?: MatchLineup;
    away?: MatchLineup;
  };
  form?: {
    home?: TeamFormSummary;
    away?: TeamFormSummary;
  };
  headToHead?: HeadToHeadSummary;
  leaders?: {
    home?: MatchTeamLeaders;
    away?: MatchTeamLeaders;
  };
  commentary?: MatchCommentaryItem[];
}

export interface StandingsRow {
  position: number;
  team: Team;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
  qualification?: string;
  form: string[];
}

export type ProviderName = 'espn' | 'api-football' | 'demo';

export interface MatchesResponse {
  provider: ProviderName;
  league: League;
  count: number;
  counts: {
    all: number;
    live: number;
    upcoming: number;
    past: number;
  };
  matches: Match[];
}

export interface MatchResponse {
  provider: ProviderName;
  match: Match;
}

export interface StandingsResponse {
  provider: ProviderName;
  league: League;
  seasonName?: string;
  rows: StandingsRow[];
}

export interface SeasonLeaderPlayer {
  rank: number;
  name: string;
  teamName?: string;
  teamLogo?: string;
  value: number;
  summary: string;
}

export interface SeasonLeaderCategory {
  name: string;
  players: SeasonLeaderPlayer[];
}

export interface LeadersResponse {
  provider: ProviderName;
  league: League;
  seasonName?: string;
  categories: SeasonLeaderCategory[];
}

export interface HealthResponse {
  ok: boolean;
  provider: ProviderName;
  liveData: boolean;
  leagueId: number;
  time: string;
}

export interface PublicConfigResponse {
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
}
