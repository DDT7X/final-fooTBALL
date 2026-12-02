import { Link } from 'react-router-dom';
import type { Match, ProviderName } from '../../shared/types';
import { useFollowing } from '../lib/following';
import { kickoffTime, shortDate, statusText } from '../lib/format';
import TeamBadge from './TeamBadge';

export default function MatchCard({ match }: { match: Match }) {
  const { isFollowing, toggle, loading } = useFollowing();
  const started = match.status === 'live' || match.status === 'finished';
  const homeScore = match.score.home;
  const awayScore = match.score.away;
  const homeLeading = started && homeScore !== null && awayScore !== null && homeScore > awayScore;
  const awayLeading = started && homeScore !== null && awayScore !== null && awayScore > homeScore;

  const renderTeam = (team: Match['home'], score: number | null, leading: boolean) => {
    const followed = isFollowing(team.id);
    return (
      <div className={leading ? 'team-row is-leading' : 'team-row'}>
        <TeamBadge team={team} size={30} />
        <span className="team-row__name">{team.name}</span>
        <button
          type="button"
          className={followed ? 'star is-on' : 'star'}
          aria-pressed={followed}
          aria-label={`${followed ? 'Remove' : 'Add'} ${team.name} ${followed ? 'from' : 'to'} favourites`}
          disabled={loading}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            toggle(team.id);
          }}
        >
          ★
        </button>
        <span className={score === null ? 'team-row__score is-pending' : 'team-row__score'}>
          {score === null ? '–' : score}
        </span>
      </div>
    );
  };

  return (
    <article className={match.status === 'live' ? 'match-card is-live' : 'match-card'}>
      <Link
        className="match-card__overlay"
        to={`/match/${encodeURIComponent(match.id)}`}
        aria-label={`${match.home.name} versus ${match.away.name}, view match statistics and probability`}
      />

      <div className="match-card__top">
        <span className={`status status--${match.status}`}>
          {match.status === 'live' && <span className="dot" aria-hidden="true" />}
          {match.status === 'scheduled'
            ? `${shortDate(match.kickoff)} · ${kickoffTime(match.kickoff)}`
            : match.status === 'finished'
              ? `FT · ${shortDate(match.kickoff)}`
              : statusText(match)}
        </span>
        <span className="match-card__round">{match.round ?? 'Premier League'}</span>
      </div>

      {renderTeam(match.home, homeScore, homeLeading)}
      {renderTeam(match.away, awayScore, awayLeading)}

      <div className="match-card__foot">
        <span className="match-card__venue">{match.venue ?? 'Premier League'}</span>
        <span className="match-card__cta">Stats & probability →</span>
      </div>
    </article>
  );
}

export function ProviderNotice({ provider }: { provider: ProviderName }) {
  if (provider !== 'demo') return null;
  return (
    <div className="notice">
      <strong>Demo dataset.</strong>
      <span>
        Showing sample Premier League fixtures. Configure <code>DATA_PROVIDER=espn</code> or remove demo override for
        live Premier League data.
      </span>
    </div>
  );
}
