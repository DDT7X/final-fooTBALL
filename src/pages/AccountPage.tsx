import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Match, Team } from '../../shared/types';
import TeamBadge from '../components/TeamBadge';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useFollowing } from '../lib/following';
import { usePredictions } from '../lib/predictions';

export default function AccountPage() {
  const { user, signOut } = useAuth();
  const { following, isFollowing, toggle, loading, syncing, syncError, cloudSynced } = useFollowing();
  const { predictions } = usePredictions();
  const [clubs, setClubs] = useState<Team[]>([]);
  const [matchesById, setMatchesById] = useState<Record<string, Match>>({});
  const [loadingClubs, setLoadingClubs] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([api.standings(controller.signal), api.matches(undefined, controller.signal)])
      .then(([standingsRes, matchesRes]) => {
        if (controller.signal.aborted) return;
        const sorted = standingsRes.rows.map((r) => r.team).sort((a, b) => a.name.localeCompare(b.name));
        setClubs(sorted);
        const map: Record<string, Match> = {};
        for (const m of matchesRes.matches) map[m.id] = m;
        setMatchesById(map);
      })
      .catch(() => {
        /* fallback if unavailable */
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingClubs(false);
      });
    return () => controller.abort();
  }, []);

  if (!user) return null;

  const fullName =
    typeof user.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
      ? user.user_metadata.full_name.trim()
      : null;

  const favouriteClubs = clubs.filter((club) => isFollowing(club.id));
  const predictionList = Object.values(predictions);
  let settled = 0;
  let correct = 0;
  for (const pred of predictionList) {
    const m = matchesById[pred.matchId];
    if (!m || m.status !== 'finished' || m.score.home === null || m.score.away === null) continue;
    settled += 1;
    const outcome = m.score.home > m.score.away ? 'home' : m.score.away > m.score.home ? 'away' : 'draw';
    if (pred.pick === outcome) correct += 1;
  }
  const accuracyPct = settled > 0 ? `${Math.round((correct / settled) * 100)}%` : '—';

  return (
    <section className="page">
      <Link className="back" to="/">
        ← Back to Premier League matches
      </Link>

      <header className="page-head">
        <div>
          <p className="eyebrow">Account & Favourites</p>
          <h1>{fullName ?? user.email ?? 'Your Account'}</h1>
          <p className="sub">
            {fullName && user.email ? `${user.email} · ` : ''}
            User ID: <code>{user.id}</code>
          </p>
        </div>

        <div className="auth-account__actions" style={{ marginTop: 0 }}>
          <button type="button" className="btn btn--ghost" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </header>

      <div className="auth-account__stats">
        <div className="auth-stat">
          <span className="auth-stat__label">User ID (DB key)</span>
          <strong className="auth-stat__value auth-stat__value--mono">{user.id}</strong>
        </div>
        <div className="auth-stat">
          <span className="auth-stat__label">Favourite clubs</span>
          <strong className="auth-stat__value">{loading || syncing ? 'Syncing…' : following.length}</strong>
        </div>
        <div className="auth-stat">
          <span className="auth-stat__label">Prediction accuracy</span>
          <strong className="auth-stat__value">
            {accuracyPct} {settled > 0 ? `(${correct}/${settled})` : `(${predictionList.length} picks)`}
          </strong>
        </div>
        <div className="auth-stat">
          <span className="auth-stat__label">Database sync</span>
          <strong className="auth-stat__value">{cloudSynced ? 'Connected (Supabase)' : 'Local per-user fallback'}</strong>
        </div>
      </div>

      {syncError && (
        <div className="alert" role="alert">
          <strong>Database table setup needed:</strong>
          <span>
            {syncError}. Run <code>supabase/schema.sql</code> in your Supabase SQL Editor so <code>user_profiles</code>{' '}
            and <code>user_followed_teams</code> sync across devices.
          </span>
        </div>
      )}

      <section className="panel" aria-label="Your favourite Premier League clubs">
        <header className="panel__head">
          <h2>Your favourite clubs</h2>
          <span>{favouriteClubs.length} followed</span>
        </header>

        {favouriteClubs.length === 0 ? (
          <p className="panel__empty">
            You haven&apos;t followed any Premier League clubs yet. Pick your favourites below or click the ★ star on
            any match card or table row.
          </p>
        ) : (
          <div className="fav-chips">
            {favouriteClubs.map((club) => (
              <button
                key={club.id}
                type="button"
                className="chip chip--toggle is-active"
                onClick={() => toggle(club.id)}
                title={`Unfollow ${club.name}`}
              >
                <TeamBadge team={club} size={20} />
                <span>{club.name}</span>
                <span>★</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="panel" aria-label="Choose Premier League clubs to follow">
        <header className="panel__head">
          <h2>All Premier League clubs</h2>
          <span>Click any club to follow or unfollow</span>
        </header>

        {loadingClubs ? (
          <p className="panel__empty">Loading clubs…</p>
        ) : clubs.length === 0 ? (
          <p className="panel__empty">Could not load clubs list right now.</p>
        ) : (
          <div className="club-picker">
            {clubs.map((club) => {
              const followed = isFollowing(club.id);
              return (
                <button
                  key={club.id}
                  type="button"
                  className={followed ? 'club-pick is-active' : 'club-pick'}
                  aria-pressed={followed}
                  disabled={loading}
                  onClick={() => toggle(club.id)}
                >
                  <TeamBadge team={club} size={26} />
                  <span className="club-pick__name">{club.name}</span>
                  <span className="club-pick__star">{followed ? '★' : '☆'}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </section>
  );
}
