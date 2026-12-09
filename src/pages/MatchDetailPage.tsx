import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Match, ProviderName, TeamFormSummary } from '../../shared/types';
import { ProviderNotice } from '../components/MatchCard';
import TeamBadge from '../components/TeamBadge';
import { api } from '../lib/api';
import { useFollowing } from '../lib/following';
import { usePredictions } from '../lib/predictions';
import { eventIcon, kickoffTime, longDate, shortDate, statusText } from '../lib/format';
import { useLivePolling } from '../lib/useLivePolling';

type DetailTab = 'overview' | 'form' | 'lineups' | 'leaders';

function FormBadge({ result }: { result: 'W' | 'D' | 'L' }) {
  return <span className={`form form--${result.toLowerCase()}`}>{result}</span>;
}

function renderTeamFormCard(form?: TeamFormSummary) {
  if (!form) return null;
  return (
    <div className="form-card">
      <div className="form-card__head">
        <strong>{form.teamName}</strong>
        <div className="form-card__pills" aria-label={`${form.teamName} last 5 results`}>
          {form.recent.map((item) => (
            <FormBadge key={item.id} result={item.result} />
          ))}
        </div>
      </div>
      <ul className="form-list">
        {form.recent.map((item) => (
          <li key={item.id}>
            <Link
              to={`/match/${encodeURIComponent(item.id)}`}
              className="form-list__row form-list__link"
              aria-label={`Open ${form.teamName} vs ${item.opponentName} (${item.score})`}
            >
              <FormBadge result={item.result} />
              <span className="form-list__ha">{item.homeAway}</span>
              <span className="form-list__opp">
                {item.opponentLogo ? (
                  <img src={item.opponentLogo} alt="" width={18} height={18} loading="lazy" />
                ) : null}
                <span>{item.opponentName}</span>
              </span>
              <span className="form-list__score">
                {item.score}
                <span className="row-arrow" aria-hidden="true">
                  →
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function MatchDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const [match, setMatch] = useState<Match | null>(null);
  const [provider, setProvider] = useState<ProviderName>('demo');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<DetailTab>('overview');
  const { isFollowing, toggle, loading: followingLoading } = useFollowing();
  const { getPick, setPick, loading: predictionsLoading } = usePredictions();

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const data = await api.match(id, signal);
        if (signal?.aborted) return;
        setMatch(data.match);
        setProvider(data.provider);
        setError(null);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : 'Could not load this Premier League match');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    const controller = new AbortController();
    setMatch(null);
    setError(null);
    setLoading(true);
    setTab('overview');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const isLive = match?.status === 'live';

  const refreshLive = useCallback(() => {
    void load();
  }, [load]);

  useLivePolling(Boolean(isLive), refreshLive);

  if (loading && !match) {
    return (
      <section className="page">
        <div className="empty">
          <h2>Loading match data…</h2>
        </div>
      </section>
    );
  }

  if (error || !match) {
    return (
      <section className="page">
        <Link className="back" to="/">
          ← Back to Premier League
        </Link>
        <div className="alert" role="alert">
          <strong>Match unavailable.</strong>
          <span>{error ?? 'This Premier League match could not be found.'}</span>
        </div>
      </section>
    );
  }

  const homeLeading =
    match.score.home !== null && match.score.away !== null && match.score.home > match.score.away;
  const awayLeading =
    match.score.home !== null && match.score.away !== null && match.score.away > match.score.home;

  const prob = match.probabilities;
  const stats = match.statistics ?? [];
  const hasLineups = Boolean(
    match.lineups?.home?.startXI.length || match.lineups?.away?.startXI.length,
  );
  const hasForm = Boolean(match.form?.home?.recent.length || match.form?.away?.recent.length);
  const hasH2H = Boolean(match.headToHead?.matches.length);
  const hasLeaders = Boolean(match.leaders?.home?.items.length || match.leaders?.away?.items.length);
  const commentary = match.commentary ?? [];
  const currentPick = getPick(match.id);
  const actualOutcome =
    match.status === 'finished' && match.score.home !== null && match.score.away !== null
      ? match.score.home > match.score.away
        ? 'home'
        : match.score.away > match.score.home
          ? 'away'
          : 'draw'
      : null;

  const tabs: Array<{ id: DetailTab; label: string }> = [
    { id: 'overview', label: 'Overview & Stats' },
    { id: 'form', label: 'Form & H2H' },
    { id: 'lineups', label: 'Lineups & Timeline' },
    { id: 'leaders', label: 'Top Performers' },
  ];

  return (
    <section className="page">
      <Link className="back" to="/">
        ← Back to Premier League
      </Link>

      <ProviderNotice provider={provider} />

      <article className="scoreboard">
        <div className="scoreboard__meta">
          <span className="scoreboard__league">{match.league.name}</span>
          <span>{match.round ?? ''}</span>
          <span className={`status status--${match.status}`}>
            {match.status === 'live' && <span className="dot" aria-hidden="true" />}
            {match.status === 'scheduled' ? 'Upcoming' : statusText(match)}
          </span>
        </div>

        <div className="scoreboard__teams">
          <div className={homeLeading ? 'scoreboard__team is-leading' : 'scoreboard__team'}>
            <TeamBadge team={match.home} size={60} />
            <span className="scoreboard__name">{match.home.name}</span>
            <span className="scoreboard__label">Home</span>
            <button
              type="button"
              className={
                isFollowing(match.home.id)
                  ? 'chip chip--toggle scoreboard__follow is-active'
                  : 'chip chip--toggle scoreboard__follow'
              }
              aria-pressed={isFollowing(match.home.id)}
              disabled={followingLoading}
              onClick={() => toggle(match.home.id)}
            >
              {isFollowing(match.home.id) ? '★ Favourite' : '☆ Follow'}
            </button>
          </div>

          <div className="scoreboard__score">
            <span>{match.score.home ?? '–'}</span>
            <span className="scoreboard__colon">:</span>
            <span>{match.score.away ?? '–'}</span>
            <span className="scoreboard__halftime">
              {match.score.halftime.home !== null
                ? `HT ${match.score.halftime.home}–${match.score.halftime.away}`
                : kickoffTime(match.kickoff)}
            </span>
          </div>

          <div className={awayLeading ? 'scoreboard__team is-leading' : 'scoreboard__team'}>
            <TeamBadge team={match.away} size={60} />
            <span className="scoreboard__name">{match.away.name}</span>
            <span className="scoreboard__label">Away</span>
            <button
              type="button"
              className={
                isFollowing(match.away.id)
                  ? 'chip chip--toggle scoreboard__follow is-active'
                  : 'chip chip--toggle scoreboard__follow'
              }
              aria-pressed={isFollowing(match.away.id)}
              disabled={followingLoading}
              onClick={() => toggle(match.away.id)}
            >
              {isFollowing(match.away.id) ? '★ Favourite' : '☆ Follow'}
            </button>
          </div>
        </div>

        <dl className="scoreboard__facts">
          <div>
            <dt>Kickoff</dt>
            <dd>
              {kickoffTime(match.kickoff)} · {longDate(match.kickoff)}
            </dd>
          </div>
          <div>
            <dt>Venue</dt>
            <dd>{match.venue ?? 'To be confirmed'}</dd>
          </div>
          <div>
            <dt>Referee</dt>
            <dd>{match.referee ?? 'To be confirmed'}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>{match.status === 'live' ? `In play — ${statusText(match)}` : statusText(match)}</dd>
          </div>
        </dl>
      </article>

      <div className="filters" style={{ marginTop: 18 }}>
        <div className="segmented" role="tablist" aria-label="Match detail sections">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? 'segmented__item is-active' : 'segmented__item'}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'overview' && (
        <>
          {prob && (
            <section className="panel" aria-label="Match win probabilities">
              <header className="panel__head">
                <h2>
                  {match.status === 'live'
                    ? 'Live win probability'
                    : match.status === 'finished'
                      ? 'Pre-match probability model'
                      : 'Win probability & forecast'}
                </h2>
                <span>
                  {prob.source === 'api-football'
                    ? 'API-Football predictions'
                    : prob.source === 'espn-odds'
                      ? 'Market odds + Poisson model'
                      : 'Poisson probability model'}
                </span>
              </header>

              <div className="prob-grid">
                <div className="prob-outcome">
                  <div className="prob-outcome__card">
                    <span className="prob-outcome__team">{match.home.name}</span>
                    <strong className="prob-outcome__pct prob-outcome__pct--home">{prob.homeWin}%</strong>
                    <span className="prob-outcome__sub">Home win</span>
                  </div>
                  <div className="prob-outcome__card">
                    <span className="prob-outcome__team">Draw</span>
                    <strong className="prob-outcome__pct prob-outcome__pct--draw">{prob.draw}%</strong>
                    <span className="prob-outcome__sub">Tie</span>
                  </div>
                  <div className="prob-outcome__card">
                    <span className="prob-outcome__team">{match.away.name}</span>
                    <strong className="prob-outcome__pct prob-outcome__pct--away">{prob.awayWin}%</strong>
                    <span className="prob-outcome__sub">Away win</span>
                  </div>
                </div>

                <div
                  className="prob-bar"
                  role="img"
                  aria-label={`Win probability: ${match.home.name} ${prob.homeWin}%, Draw ${prob.draw}%, ${match.away.name} ${prob.awayWin}%`}
                >
                  <span className="prob-bar__seg prob-bar__seg--home" style={{ width: `${prob.homeWin}%` }} />
                  <span className="prob-bar__seg prob-bar__seg--draw" style={{ width: `${prob.draw}%` }} />
                  <span className="prob-bar__seg prob-bar__seg--away" style={{ width: `${prob.awayWin}%` }} />
                </div>

                <div className="prob-metrics">
                  <div className="prob-metric">
                    <span>Expected Goals (xG)</span>
                    <strong>
                      {prob.expectedGoals.home.toFixed(2)} – {prob.expectedGoals.away.toFixed(2)}
                    </strong>
                  </div>
                  <div className="prob-metric">
                    <span>Over 2.5 Goals</span>
                    <strong>{prob.over25}%</strong>
                  </div>
                  <div className="prob-metric">
                    <span>Both Teams Score</span>
                    <strong>{prob.btts}%</strong>
                  </div>
                  {prob.advice && (
                    <div className="prob-metric">
                      <span>Forecast Call</span>
                      <strong>{prob.advice}</strong>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          <section className="panel" aria-label="Your match prediction">
            <header className="panel__head">
              <h2>Your prediction</h2>
              <span>
                {actualOutcome && currentPick
                  ? currentPick === actualOutcome
                    ? 'Correct ✓'
                    : 'Missed ✕'
                  : currentPick
                    ? 'Saved to your account'
                    : match.status === 'scheduled'
                      ? 'Pick before kickoff'
                      : 'Match started'}
              </span>
            </header>
            <div className="segmented" role="group" aria-label="Pick match winner">
              {(
                [
                  { id: 'home', label: `${match.home.shortName} Win` },
                  { id: 'draw', label: 'Draw' },
                  { id: 'away', label: `${match.away.shortName} Win` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={currentPick === opt.id ? 'segmented__item is-active' : 'segmented__item'}
                  disabled={predictionsLoading || match.status !== 'scheduled'}
                  onClick={() => setPick(match.id, opt.id, match.home.name, match.away.name)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          <section className="panel" aria-label="Match statistics">
            <header className="panel__head">
              <h2>{match.statsType === 'pre-match' ? 'Pre-match team comparison' : 'Match statistics'}</h2>
              <span>
                {match.home.shortName} vs {match.away.shortName}
              </span>
            </header>

            {stats.length === 0 ? (
              <p className="panel__empty">Statistics will appear once match data becomes available.</p>
            ) : (
              <div className="stats-list">
                {stats.map((stat) => (
                  <div key={stat.label} className="stat-row">
                    <div className="stat-row__values">
                      <span className="stat-row__home">{stat.home}</span>
                      <span className="stat-row__label">{stat.label}</span>
                      <span className="stat-row__away">{stat.away}</span>
                    </div>
                    <div className="stat-row__bars" aria-hidden="true">
                      <div className="stat-row__track stat-row__track--left">
                        <span
                          className="stat-row__fill stat-row__fill--home"
                          style={{ width: `${stat.homePct ?? 50}%` }}
                        />
                      </div>
                      <div className="stat-row__track stat-row__track--right">
                        <span
                          className="stat-row__fill stat-row__fill--away"
                          style={{ width: `${stat.awayPct ?? 50}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {tab === 'form' && (
        <>
          {hasForm ? (
            <section className="panel" aria-label="Team form">
              <header className="panel__head">
                <h2>Recent team form</h2>
                <span>Last 5 matches</span>
              </header>
              <div className="detail-two-col">
                {renderTeamFormCard(match.form?.home)}
                {renderTeamFormCard(match.form?.away)}
              </div>
            </section>
          ) : null}

          {hasH2H ? (
            <section className="panel" aria-label="Head to head">
              <header className="panel__head">
                <h2>Head-to-head</h2>
                <span>{match.headToHead?.summary}</span>
              </header>
              <ul className="h2h-list">
                {match.headToHead?.matches.map((item) => (
                  <li key={item.id}>
                    <Link
                      to={`/match/${encodeURIComponent(item.id)}`}
                      className="h2h-row h2h-row--link"
                      aria-label={`Open ${item.homeName} ${item.homeScore} - ${item.awayScore} ${item.awayName}`}
                    >
                      <span className="h2h-row__date">{item.date ? shortDate(item.date) : '—'}</span>
                      <span className="h2h-row__teams">
                        <strong>{item.homeName}</strong>
                        <span className="h2h-row__score">
                          {item.homeScore} – {item.awayScore}
                        </span>
                        <strong>{item.awayName}</strong>
                      </span>
                      <span className="h2h-row__comp">
                        {item.competition ?? ''}
                        <span className="row-arrow" aria-hidden="true">
                          →
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {!hasForm && !hasH2H && (
            <section className="panel">
              <p className="panel__empty">Form and head-to-head data are not available for this fixture yet.</p>
            </section>
          )}
        </>
      )}

      {tab === 'lineups' && (
        <>
          <section className="panel" aria-label="Match timeline">
            <header className="panel__head">
              <h2>Match timeline</h2>
              <span>
                {match.events.length} key {match.events.length === 1 ? 'moment' : 'moments'}
              </span>
            </header>
            {match.events.length === 0 ? (
              <p className="panel__empty">
                {match.status === 'scheduled'
                  ? 'No events yet — this Premier League fixture has not kicked off.'
                  : 'No goals, cards, or substitutions recorded.'}
              </p>
            ) : (
              <ol className="timeline">
                {match.events.map((event) => (
                  <li
                    key={event.id}
                    className={event.teamId === match.away.id ? 'timeline__row is-away' : 'timeline__row'}
                  >
                    <span className="timeline__minute">{event.minute}&apos;</span>
                    <span className="timeline__icon" aria-hidden="true">
                      {eventIcon(event.type)}
                    </span>
                    <span className="timeline__player">
                      {event.player}
                      {event.assist ? <em>Assist: {event.assist}</em> : null}
                      {event.detail ? <em>{event.detail}</em> : null}
                    </span>
                    <span className="timeline__team">
                      {event.teamId === match.home.id ? match.home.name : match.away.name}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {hasLineups && (
            <section className="panel" aria-label="Team lineups">
              <header className="panel__head">
                <h2>Lineups</h2>
                <span>
                  {match.lineups?.home?.formation ?? '–'} · {match.lineups?.away?.formation ?? '–'}
                </span>
              </header>
              <div className="lineups-grid">
                {[
                  { team: match.home, lineup: match.lineups?.home },
                  { team: match.away, lineup: match.lineups?.away },
                ].map(({ team, lineup }) => (
                  <div key={team.id} className="lineup-col">
                    <div className="lineup-col__head">
                      <strong>{team.name}</strong>
                      <span>{lineup?.formation ?? ''}</span>
                    </div>
                    {lineup?.coach && <p className="lineup-col__coach">Manager: {lineup.coach}</p>}
                    <p className="lineup-col__subhead">Starting XI</p>
                    <ul className="lineup-list">
                      {(lineup?.startXI ?? []).map((p, idx) => (
                        <li key={`${team.id}-xi-${p.name}-${idx}`}>
                          <span className="lineup-list__num">{p.number ?? '–'}</span>
                          <span className="lineup-list__name">{p.name}</span>
                          <span className="lineup-list__pos">{p.pos ?? ''}</span>
                        </li>
                      ))}
                    </ul>
                    {(lineup?.substitutes?.length ?? 0) > 0 && (
                      <>
                        <p className="lineup-col__subhead">Substitutes</p>
                        <ul className="lineup-list lineup-list--subs">
                          {(lineup?.substitutes ?? []).map((p, idx) => (
                            <li key={`${team.id}-sub-${p.name}-${idx}`}>
                              <span className="lineup-list__num">{p.number ?? '–'}</span>
                              <span className="lineup-list__name">{p.name}</span>
                              <span className="lineup-list__pos">{p.pos ?? ''}</span>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {commentary.length > 0 && (
            <section className="panel" aria-label="Live match commentary">
              <header className="panel__head">
                <h2>{match.status === 'live' ? 'Live commentary' : 'Match commentary'}</h2>
                <span>Latest {commentary.length} updates</span>
              </header>
              <ol className="commentary-list">
                {commentary.map((item) => (
                  <li key={item.id} className="commentary-row">
                    <span className="commentary-row__min">{item.minute}</span>
                    <div className="commentary-row__body">
                      <p>{item.text}</p>
                      {item.teamName ? <span>{item.teamName}</span> : null}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}

      {tab === 'leaders' && (
        <section className="panel" aria-label="Top performers">
          <header className="panel__head">
            <h2>Top performers</h2>
            <span>Match leaders</span>
          </header>
          {!hasLeaders ? (
            <p className="panel__empty">Player performance leaders will appear once the match starts.</p>
          ) : (
            <div className="detail-two-col">
              {[match.leaders?.home, match.leaders?.away]
                .filter((group): group is NonNullable<typeof group> => Boolean(group))
                .map((group) => (
                  <div key={group.teamId} className="leader-card">
                    <strong className="leader-card__team">{group.teamName}</strong>
                    <ul className="leader-list">
                      {group.items.map((item) => (
                        <li key={`${group.teamId}-${item.category}`} className="leader-row">
                          <div className="leader-row__meta">
                            <span className="leader-row__cat">{item.category}</span>
                            <span className="leader-row__player">
                              {item.player}
                              {item.position ? <em>{item.position}</em> : null}
                            </span>
                            {item.summary ? <span className="leader-row__sub">{item.summary}</span> : null}
                          </div>
                          <div className="leader-row__val">
                            <strong>{item.statValue}</strong>
                            <span>{item.statLabel}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </div>
          )}
        </section>
      )}
    </section>
  );
}
