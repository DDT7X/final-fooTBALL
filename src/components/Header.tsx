import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import type { HealthResponse } from '../../shared/types';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useFollowing } from '../lib/following';

export default function Header() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const { user, loading: authLoading, signOut } = useAuth();
  const { following } = useFollowing();

  useEffect(() => {
    const controller = new AbortController();
    api
      .health(controller.signal)
      .then(setHealth)
      .catch(() => setHealth(null));
    return () => controller.abort();
  }, []);

  const userLabel =
    typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
      ? user.user_metadata.full_name.trim()
      : user?.email ?? 'Account';

  return (
    <header className="header">
      <div className="header__inner">
        <Link to="/" className="brand" aria-label="FullTime Premier League home">
          <span className="brand__mark" aria-hidden="true">
            <span />
          </span>
          <span className="brand__text">
            Full<span>Time</span>
          </span>
          <span className="brand__league">Premier League</span>
        </Link>

        {!authLoading && user ? (
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end className={({ isActive }) => (isActive ? 'nav__link is-active' : 'nav__link')}>
              Matches
            </NavLink>
            <NavLink to="/table" className={({ isActive }) => (isActive ? 'nav__link is-active' : 'nav__link')}>
              Table
            </NavLink>
            <NavLink to="/leaders" className={({ isActive }) => (isActive ? 'nav__link is-active' : 'nav__link')}>
              Leaders
            </NavLink>
            <NavLink to="/account" className={({ isActive }) => (isActive ? 'nav__link is-active' : 'nav__link')}>
              Favourites{following.length > 0 ? ` (${following.length})` : ''}
            </NavLink>
          </nav>
        ) : null}

        <div className="header__right">
          <span
            className={health?.liveData ? 'pill pill--live' : 'pill'}
            title={health?.liveData ? 'Streaming live Premier League data' : 'Running on demo Premier League fixtures'}
          >
            <span className="pill__dot" aria-hidden="true" />
            {health ? (health.liveData ? 'Live feed' : 'Demo feed') : 'Connecting…'}
          </span>

          {!authLoading && user ? (
            <div className="header__auth">
              <Link to="/account" className="user-chip" title={`User ID: ${user.id}`}>
                <span className="user-chip__dot" aria-hidden="true" />
                <span className="user-chip__name">{userLabel}</span>
              </Link>
              <button type="button" className="btn btn--small btn--ghost" onClick={() => void signOut()}>
                Sign out
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
