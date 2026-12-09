import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { LeadersResponse } from '../../shared/types';
import { ProviderNotice } from '../components/MatchCard';
import { api } from '../lib/api';

export default function LeadersPage() {
  const [data, setData] = useState<LeadersResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await api.leaders(signal);
      if (signal?.aborted) return;
      setData(result);
      setError(null);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : 'Could not load Premier League leaders');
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

  return (
    <section className="page">
      <Link className="back" to="/">
        ← Back to Premier League matches
      </Link>

      <header className="page-head">
        <div>
          <p className="eyebrow">Premier League · Player Stats</p>
          <h1>{data?.seasonName ? `${data.seasonName} Leaders` : 'Season Leaders'}</h1>
          <p className="sub">Top goalscorers and assist providers across the Premier League.</p>
        </div>
      </header>

      {data ? <ProviderNotice provider={data.provider} /> : null}

      {error ? (
        <div className="alert" role="alert">
          <strong>Could not load season leaders.</strong>
          <span>{error}</span>
          <button type="button" className="btn btn--small" onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="empty">
          <h2>Loading season leaders…</h2>
        </div>
      ) : !data || data.categories.length === 0 ? (
        <div className="empty">
          <h2>No season leader stats available right now</h2>
        </div>
      ) : (
        <div className="detail-two-col">
          {data.categories.map((category) => (
            <section key={category.name} className="panel" style={{ marginTop: 0 }} aria-label={category.name}>
              <header className="panel__head">
                <h2>{category.name}</h2>
                <span>Top {category.players.length}</span>
              </header>
              <ol className="leader-list">
                {category.players.map((player) => (
                  <li key={`${category.name}-${player.rank}-${player.name}`} className="leader-row">
                    <div className="leader-row__meta">
                      <span className="leader-row__player">
                        <span className="lineup-list__num" style={{ marginRight: 8 }}>
                          {player.rank}.
                        </span>
                        {player.name}
                      </span>
                      <span className="leader-row__sub">
                        {player.teamName ? `${player.teamName} · ` : ''}
                        {player.summary}
                      </span>
                    </div>
                    <div className="leader-row__val">
                      <strong>{player.value}</strong>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
