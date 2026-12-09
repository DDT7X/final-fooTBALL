import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { StandingsResponse } from '../../shared/types';
import { ProviderNotice } from '../components/MatchCard';
import TeamBadge from '../components/TeamBadge';
import { api } from '../lib/api';
import { useFollowing } from '../lib/following';

function zoneClass(qualification?: string): string {
  const q = (qualification ?? '').toLowerCase();
  if (q.includes('champions league')) return 'is-ucl';
  if (q.includes('europa')) return 'is-uel';
  if (q.includes('conference')) return 'is-uecl';
  if (q.includes('relegation')) return 'is-rel';
  return '';
}

export default function TablePage() {
  const [data, setData] = useState<StandingsResponse | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { isFollowing, toggle, loading: followingLoading } = useFollowing();

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await api.standings(signal);
      if (signal?.aborted) return;
      setData(result);
      setError(null);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : 'Could not load Premier League standings');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const rows = useMemo(() => {
    const all = data?.rows ?? [];
    const term = query.trim().toLowerCase();
    if (!term) return all;
    return all.filter((row) => row.team.name.toLowerCase().includes(term));
  }, [data, query]);

  return (
    <section className="page">
      <Link className="back" to="/">
        ← Back to Premier League matches
      </Link>

      <header className="page-head">
        <div>
          <p className="eyebrow">England · Standings</p>
          <h1>{data?.seasonName ?? 'Premier League Table'}</h1>
          <p className="sub">Live league table across all 20 Premier League clubs.</p>
        </div>

        <div className="page-head__search">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter club"
            aria-label="Filter club in Premier League table"
          />
        </div>
      </header>

      {data ? <ProviderNotice provider={data.provider} /> : null}

      {error ? (
        <div className="alert" role="alert">
          <strong>Could not load standings.</strong>
          <span>{error}</span>
          <button type="button" className="btn btn--small" onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="empty">
          <h2>Loading Premier League table…</h2>
        </div>
      ) : rows.length === 0 ? (
        <div className="empty">
          <h2>No clubs match &ldquo;{query}&rdquo;</h2>
          <div className="empty__actions">
            <button type="button" className="btn" onClick={() => setQuery('')}>
              Show all clubs
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="panel panel--table">
            <table className="table">
              <thead>
                <tr>
                  <th aria-label="Position">#</th>
                  <th>Club</th>
                  <th aria-label="Favourite">★</th>
                  <th title="Played">P</th>
                  <th title="Won">W</th>
                  <th title="Drawn">D</th>
                  <th title="Lost">L</th>
                  <th title="Goals For">GF</th>
                  <th title="Goals Against">GA</th>
                  <th title="Goal Difference">GD</th>
                  <th title="Points">Pts</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const followed = isFollowing(row.team.id);
                  const rowClasses = [zoneClass(row.qualification), followed ? 'is-favourite-row' : '']
                    .filter(Boolean)
                    .join(' ');
                  return (
                    <tr key={row.team.id} className={rowClasses} title={row.qualification ?? ''}>
                      <td className="table__pos">{row.position}</td>
                      <td>
                        <Link to={`/?club=${encodeURIComponent(String(row.team.id))}`} className="table__team">
                          <TeamBadge team={row.team} size={24} />
                          <span>{row.team.name}</span>
                        </Link>
                      </td>
                      <td className="table__fav">
                        <button
                          type="button"
                          className={followed ? 'star is-on' : 'star'}
                          aria-pressed={followed}
                          aria-label={`${followed ? 'Remove' : 'Add'} ${row.team.name} ${followed ? 'from' : 'to'} favourites`}
                          disabled={followingLoading}
                          onClick={() => toggle(row.team.id)}
                        >
                          ★
                        </button>
                      </td>
                      <td>{row.played}</td>
                      <td>{row.won}</td>
                      <td>{row.drawn}</td>
                      <td>{row.lost}</td>
                      <td>{row.goalsFor}</td>
                      <td>{row.goalsAgainst}</td>
                      <td>{row.goalDiff > 0 ? `+${row.goalDiff}` : row.goalDiff}</td>
                      <td className="table__points">{row.points}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="table-legend" aria-label="Qualification and relegation zones">
            <span className="legend-item">
              <span className="legend-dot legend-dot--ucl" /> Champions League
            </span>
            <span className="legend-item">
              <span className="legend-dot legend-dot--uel" /> Europa League
            </span>
            <span className="legend-item">
              <span className="legend-dot legend-dot--rel" /> Relegation
            </span>
          </div>
        </>
      )}
    </section>
  );
}
