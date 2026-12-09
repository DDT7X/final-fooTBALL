import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Match, MatchesResponse } from '../../shared/types';
import MatchCard, { ProviderNotice } from '../components/MatchCard';
import { api, type MatchFilter } from '../lib/api';
import { useFollowing } from '../lib/following';
import { shortDate } from '../lib/format';
import { useLivePolling } from '../lib/useLivePolling';

const FILTER_TABS: Array<{ id: MatchFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'live', label: 'Live' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'past', label: 'Past' },
];

function localDayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function MatchesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState<MatchFilter>('all');
  const [onlyFavourites, setOnlyFavourites] = useState(false);
  const [selectedClub, setSelectedClub] = useState<string>(() => searchParams.get('club') ?? 'all');
  const [selectedDay, setSelectedDay] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [data, setData] = useState<MatchesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { following, isFollowing } = useFollowing();

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await api.matches(undefined, signal);
      if (signal?.aborted) return;
      setData(result);
      setError(null);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : 'Could not load Premier League matches');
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

  const anyLive = (data?.counts.live ?? 0) > 0;

  const refreshLive = useCallback(() => {
    void load();
  }, [load]);

  useLivePolling(anyLive, refreshLive);

  const clubs = useMemo(() => {
    const map = new Map<string, string>();
    for (const match of data?.matches ?? []) {
      map.set(String(match.home.id), match.home.name);
      map.set(String(match.away.id), match.away.name);
    }
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [data]);

  const matchdays = useMemo(() => {
    const counts = new Map<string, { key: string; label: string; count: number; kickoff: string }>();
    for (const match of data?.matches ?? []) {
      const key = localDayKey(match.kickoff);
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, {
          key,
          label: shortDate(match.kickoff),
          count: 1,
          kickoff: match.kickoff,
        });
      }
    }
    return [...counts.values()].sort((a, b) => a.key.localeCompare(b.key));
  }, [data]);

  const searchedMatches = useMemo(() => {
    const all = data?.matches ?? [];
    const term = query.trim().toLowerCase();
    return all.filter((match) => {
      if (onlyFavourites && !isFollowing(match.home.id) && !isFollowing(match.away.id)) {
        return false;
      }
      if (selectedClub !== 'all' && String(match.home.id) !== selectedClub && String(match.away.id) !== selectedClub) {
        return false;
      }
      if (selectedDay !== 'all' && localDayKey(match.kickoff) !== selectedDay) {
        return false;
      }
      if (term) {
        const hay = [match.home.name, match.away.name, match.round ?? '', match.venue ?? ''];
        if (!hay.some((value) => value.toLowerCase().includes(term))) return false;
      }
      return true;
    });
  }, [data, onlyFavourites, isFollowing, selectedClub, selectedDay, query]);

  const liveMatches = useMemo(() => searchedMatches.filter((m) => m.status === 'live'), [searchedMatches]);
  const upcomingMatches = useMemo(() => searchedMatches.filter((m) => m.status === 'scheduled'), [searchedMatches]);
  const pastMatches = useMemo(() => searchedMatches.filter((m) => m.status === 'finished'), [searchedMatches]);

  const tabCount = (id: MatchFilter): number => {
    if (id === 'live') return liveMatches.length;
    if (id === 'upcoming') return upcomingMatches.length;
    if (id === 'past') return pastMatches.length;
    return searchedMatches.length;
  };

  const sections: Array<{ id: string; title: string; subtitle: string; items: Match[] }> = useMemo(() => {
    if (filter === 'live') {
      return [{ id: 'live', title: 'Live matches', subtitle: 'In play right now', items: liveMatches }];
    }
    if (filter === 'upcoming') {
      return [{ id: 'upcoming', title: 'Upcoming fixtures', subtitle: 'Next Premier League games', items: upcomingMatches }];
    }
    if (filter === 'past') {
      return [{ id: 'past', title: 'Past results', subtitle: 'Recent full-time scores', items: pastMatches }];
    }
    return [
      { id: 'live', title: 'Live now', subtitle: 'Real-time Premier League action', items: liveMatches },
      { id: 'upcoming', title: 'Upcoming fixtures', subtitle: 'Scheduled Premier League matches', items: upcomingMatches },
      { id: 'past', title: 'Past results', subtitle: 'Completed Premier League matches', items: pastMatches },
    ].filter((section) => section.items.length > 0);
  }, [filter, liveMatches, upcomingMatches, pastMatches]);

  const visibleCount = sections.reduce((sum, section) => sum + section.items.length, 0);
  const hasQuickFilters = onlyFavourites || selectedClub !== 'all' || selectedDay !== 'all' || query.trim() !== '';

  const resetAllFilters = () => {
    setFilter('all');
    setOnlyFavourites(false);
    setSelectedClub('all');
    setSelectedDay('all');
    setQuery('');
    if (searchParams.has('club')) {
      setSearchParams({}, { replace: true });
    }
  };

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">England · Top Flight</p>
          <h1>Premier League</h1>
          <p className="sub">
            {liveMatches.length} live · {upcomingMatches.length} upcoming · {pastMatches.length} past — click any match
            for probabilities & statistics
          </p>
        </div>

        <div className="page-head__search">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search club or stadium"
            aria-label="Search Premier League club or stadium"
          />
        </div>
      </header>

      {data ? <ProviderNotice provider={data.provider} /> : null}

      {error ? (
        <div className="alert" role="alert">
          <strong>Could not load Premier League matches.</strong>
          <span>{error}</span>
          <button type="button" className="btn btn--small" onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : null}

      <div className="filters">
        <div className="segmented" role="tablist" aria-label="Filter Premier League matches">
          {FILTER_TABS.map((tab) => {
            const count = tabCount(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                className={filter === tab.id ? 'segmented__item is-active' : 'segmented__item'}
                onClick={() => setFilter(tab.id)}
              >
                {tab.label}
                <span className={tab.id === 'live' && count > 0 ? 'segmented__badge' : 'segmented__count'}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <select
          className="select"
          aria-label="Filter by Premier League club"
          value={selectedClub}
          onChange={(event) => setSelectedClub(event.target.value)}
        >
          <option value="all">All clubs</option>
          {clubs.map((club) => (
            <option key={club.id} value={club.id}>
              {club.name}
            </option>
          ))}
        </select>

        <select
          className="select"
          aria-label="Filter by matchday date"
          value={selectedDay}
          onChange={(event) => setSelectedDay(event.target.value)}
        >
          <option value="all">All matchdays</option>
          {matchdays.map((day) => (
            <option key={day.key} value={day.key}>
              {day.label} ({day.count})
            </option>
          ))}
        </select>

        <button
          type="button"
          className={onlyFavourites ? 'chip chip--toggle is-active' : 'chip chip--toggle'}
          aria-pressed={onlyFavourites}
          onClick={() => setOnlyFavourites((value) => !value)}
        >
          ★ Favourites{following.length > 0 ? ` (${following.length})` : ''}
        </button>

        {hasQuickFilters && (
          <button type="button" className="chip chip--toggle" onClick={resetAllFilters}>
            Reset filters ✕
          </button>
        )}
      </div>

      {loading && !data ? (
        <div className="empty">
          <h2>Loading Premier League…</h2>
          <p>Fetching past results, live matches and upcoming fixtures.</p>
        </div>
      ) : visibleCount === 0 ? (
        <div className="empty">
          <h2>
            {filter === 'live'
              ? 'No live Premier League matches right now'
              : filter === 'upcoming'
                ? 'No upcoming Premier League fixtures found'
                : filter === 'past'
                  ? 'No recent Premier League results found'
                  : 'No Premier League matches found'}
          </h2>
          <p>
            {hasQuickFilters
              ? 'No matches fit your club, matchday, or search filter.'
              : 'Switch tabs to browse upcoming fixtures or recent Premier League results.'}
          </p>
          <div className="empty__actions">
            {filter !== 'all' && (
              <button type="button" className="btn" onClick={() => setFilter('all')}>
                View all matches
              </button>
            )}
            {hasQuickFilters && (
              <button type="button" className="btn btn--ghost" onClick={resetAllFilters}>
                Clear filters
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="leagues">
          {sections.map((section) => (
            <section key={section.id} className="league-block" aria-label={section.title}>
              <header className="league-block__head">
                <h2>{section.title}</h2>
                <span className="league-block__country">{section.subtitle}</span>
                <span className="league-block__count">
                  {section.items.length} {section.items.length === 1 ? 'match' : 'matches'}
                </span>
              </header>
              <div className="match-grid">
                {section.items.map((match) => (
                  <MatchCard key={match.id} match={match} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
