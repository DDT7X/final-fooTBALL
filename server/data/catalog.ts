import { PREMIER_LEAGUE_ID } from '../../shared/leagues.js';

export interface PremierLeagueClub {
  id: number;
  name: string;
  venue: string;
}

/**
 * Premier League clubs (API-Football league ID 39) used by the demo fallback provider
 * when FOOTBALL_API_KEY is not set.
 */
export const PREMIER_LEAGUE_CLUBS: PremierLeagueClub[] = [
  { id: 42, name: 'Arsenal', venue: 'Emirates Stadium' },
  { id: 66, name: 'Aston Villa', venue: 'Villa Park' },
  { id: 35, name: 'Bournemouth', venue: 'Vitality Stadium' },
  { id: 55, name: 'Brentford', venue: 'Gtech Community Stadium' },
  { id: 51, name: 'Brighton', venue: 'Amex Stadium' },
  { id: 49, name: 'Chelsea', venue: 'Stamford Bridge' },
  { id: 52, name: 'Crystal Palace', venue: 'Selhurst Park' },
  { id: 45, name: 'Everton', venue: 'Goodison Park' },
  { id: 36, name: 'Fulham', venue: 'Craven Cottage' },
  { id: 57, name: 'Ipswich Town', venue: 'Portman Road' },
  { id: 46, name: 'Leicester City', venue: 'King Power Stadium' },
  { id: 40, name: 'Liverpool', venue: 'Anfield' },
  { id: 50, name: 'Manchester City', venue: 'Etihad Stadium' },
  { id: 33, name: 'Manchester United', venue: 'Old Trafford' },
  { id: 34, name: 'Newcastle United', venue: "St. James' Park" },
  { id: 65, name: 'Nottingham Forest', venue: 'The City Ground' },
  { id: 41, name: 'Southampton', venue: "St. Mary's Stadium" },
  { id: 47, name: 'Tottenham Hotspur', venue: 'Tottenham Hotspur Stadium' },
  { id: 48, name: 'West Ham United', venue: 'London Stadium' },
  { id: 39, name: 'Wolves', venue: 'Molineux Stadium' },
];

export const PREMIER_LEAGUE_META = {
  id: PREMIER_LEAGUE_ID,
  name: 'Premier League',
  country: 'England',
  code: 'PL',
  perDay: 4,
  slots: ['12:30', '15:00', '17:30', '20:00'],
};
