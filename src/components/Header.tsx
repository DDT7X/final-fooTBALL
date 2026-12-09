import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../lib/auth';

export default function Header() {
  const { user, loading: authLoading, signOut } = useAuth();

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
            <NavLink to="/compare" className={({ isActive }) => (isActive ? 'nav__link is-active' : 'nav__link')}>
              Compare
            </NavLink>
          </nav>
        ) : null}

        <div className="header__right">
          {!authLoading && user ? (
            <div className="header__auth">
              <Link to="/account" className="user-chip" title="Account & Favourite Teams">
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
