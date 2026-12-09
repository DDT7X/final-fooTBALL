import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Match, StandingsRow } from '../../shared/types';
import TeamBadge from '../components/TeamBadge';
import { api } from '../lib/api';

function winRate(row: StandingsRow): number {
  return row.played > 0 ? Math.round((row.won / row.played) * 100) : 0;
}

function goalsPerGame(goals: number, played: number): number {
  return played > 0 ? Number((goals / played).toFixed(2)) : 0;
}

function computeMatchup(a: StandingsRow, b: StandingsRow) {
  const aStrength = Math.max(0.4, (a.points + 5) / Math.max(1, a.played));
  const bStrength = Math.max(0.4, (b.points + 5) / Math.max(1, b.played));
  const aAttack = goalsPerGame(a.goalsFor, a.played) || 1.2;
  const bAttack = goalsPerGame(b.goalsFor, b.played) || 1.2;
  const aDef = goalsPerGame(a.goalsAgainst, a.played) || 1.2;
  const bDef = goalsPerGame(b.goalsAgainst, b.played) || 1.2;

  const xgA = Number(Math.min(3.2, Math.max(0.5, ((aAttack + bDef) / 2) * 1.08)).toFixed(2));
  const xgB = Number(Math.min(3.0, Math.max(0.4, ((bAttack + aDef) / 2) * 0.94)).toFixed(2));

  const rawA = aStrength * 1.12;
  const rawB = bStrength;
  const rawD = (rawA + rawB) * 0.28;
  const total = rawA + rawB + rawD;

  const aWin = Math.round((rawA / total) * 100);
  const bWin = Math.round((rawB / total) * 100);
  const draw = Math.max(5, 100 - aWin - bWin);

  return { aWin, draw, bWin, xgA, xgB };
}

export default function ComparePage() {
  const [rows, setRows] = useState<StandingsRow[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [clubAId, setClubAId] = useState<string>('');
  const [clubBId, setClubBId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([api.standings(controller.signal), api.matches(undefined, controller.signal)])
      .then(([standingsRes, matchesRes]) => {
        if (controller.signal.aborted) return;
        setRows(standingsRes.rows);
        setMatches(matchesRes.matches);
        if (standingsRes.rows.length >= 2) {
          setClubAId(String(standingsRes.rows[0].team.id));
          setClubBId(String(standingsRes.rows[1].team.id));
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Could not load club comparison data');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const sortedClubs = useMemo(
    () => [...rows].sort((a, b) => a.team.name.localeCompare(b.team.name)),
    [rows],
  );

  const clubA = rows.find((r) => String(r.team.id) === clubAId);
  const clubB = rows.find((r) => String(r.team.id) === clubBId);

  const directMatch = useMemo(() => {
    if (!clubA || !clubB) return null;
    return (
      matches.find(
        (m) =>
          (m.home.id === clubA.team.id && m.away.id === clubB.team.id) ||
          (m.home.id === clubB.team.id && m.away.id === clubA.team.id),
      ) ?? null
    );
  }, [matches, clubA, clubB]);

  const matchup = clubA && clubB ? computeMatchup(clubA, clubB) : null;

  const swapClubs = () => {
    setClubAId(clubBId);
    setClubBId(clubAId);
  };

  return (
    <section className="page">
      <Link className="back" to="/">
        ← Back to Premier League matches
      </Link>

      <header className="page-head">
        <div>
          <p className="eyebrow">Premier League · Head-to-Head Lab</p>
          <h1>Club Comparison</h1>
          <p className="sub">Compare any two Premier League clubs side-by-side.</p>
        </div>
      </header>

      {error ? (
        <div className="alert" role="alert">
          <strong>Could not load clubs.</strong>
          <span>{error}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="empty">
          <h2>Loading clubs…</h2>
        </div>
      ) : (
        <>
          <div className="filters">
            <select
              className="select"
              aria-label="Select first club"
              value={clubAId}
              onChange={(event) => setClubAId(event.target.value)}
            >
              {sortedClubs.map((r) => (
                <option key={r.team.id} value={String(r.team.id)}>
                  {r.team.name} (#{r.position})
                </option>
              ))}
            </select>

            <button type="button" className="btn btn--small btn--ghost" onClick={swapClubs} title="Swap clubs">
              ⇄ Swap
            </button>

            <select
              className="select"
              aria-label="Select second club"
              value={clubBId}
              onChange={(event) => setClubBId(event.target.value)}
            >
              {sortedClubs.map((r) => (
                <option key={r.team.id} value={String(r.team.id)}>
                  {r.team.name} (#{r.position})
                </option>
              ))}
            </select>

            {directMatch ? (
              <Link to={`/match/${encodeURIComponent(directMatch.id)}`} className="btn btn--small">
                Open Fixture →
              </Link>
            ) : null}
          </div>

          {clubA && clubB && matchup ? (
            <>
              <section className="panel" aria-label="Simulated matchup probability">
                <header className="panel__head">
                  <h2>Simulated Matchup ({clubA.team.shortName} at Home)</h2>
                  <span>
                    xG {matchup.xgA} – {matchup.xgB}
                  </span>
                </header>

                <div className="prob-grid">
                  <div className="prob-outcome">
                    <div className="prob-outcome__card">
                      <TeamBadge team={clubA.team} size={36} />
                      <span className="prob-outcome__team">{clubA.team.name}</span>
                      <strong className="prob-outcome__pct prob-outcome__pct--home">{matchup.aWin}%</strong>
                    </div>
                    <div className="prob-outcome__card">
                      <span className="prob-outcome__team">Draw</span>
                      <strong className="prob-outcome__pct prob-outcome__pct--draw">{matchup.draw}%</strong>
                    </div>
                    <div className="prob-outcome__card">
                      <TeamBadge team={clubB.team} size={36} />
                      <span className="prob-outcome__team">{clubB.team.name}</span>
                      <strong className="prob-outcome__pct prob-outcome__pct--away">{matchup.bWin}%</strong>
                    </div>
                  </div>

                  <div className="prob-bar">
                    <span className="prob-bar__seg prob-bar__seg--home" style={{ width: `${matchup.aWin}%` }} />
                    <span className="prob-bar__seg prob-bar__seg--draw" style={{ width: `${matchup.draw}%` }} />
                    <span className="prob-bar__seg prob-bar__seg--away" style={{ width: `${matchup.bWin}%` }} />
                  </div>
                </div>
              </section>

              <section className="panel" aria-label="Season stats comparison">
                <header className="panel__head">
                  <h2>Season Stats</h2>
                  <span>
                    {clubA.team.shortName} vs {clubB.team.shortName}
                  </span>
                </header>

                <div className="stats-list">
                  {[
                    { label: 'League Position', a: `#${clubA.position}`, b: `#${clubB.position}`, aN: 21 - clubA.position, bN: 21 - clubB.position },
                    { label: 'Points', a: clubA.points, b: clubB.points, aN: clubA.points, bN: clubB.points },
                    { label: 'Win Rate', a: `${winRate(clubA)}%`, b: `${winRate(clubB)}%`, aN: winRate(clubA), bN: winRate(clubB) },
                    { label: 'Goals Scored', a: clubA.goalsFor, b: clubB.goalsFor, aN: clubA.goalsFor, bN: clubB.goalsFor },
                    { label: 'Goals Conceded', a: clubA.goalsAgainst, b: clubB.goalsAgainst, aN: clubA.goalsAgainst, bN: clubB.goalsAgainst },
                    { label: 'Goal Difference', a: clubA.goalDiff > 0 ? `+${clubA.goalDiff}` : clubA.goalDiff, b: clubB.goalDiff > 0 ? `+${clubB.goalDiff}` : clubB.goalDiff, aN: Math.max(0, clubA.goalDiff + 20), bN: Math.max(0, clubB.goalDiff + 20) },
                  ].map((item) => {
                    const sum = item.aN + item.bN || 1;
                    const aPct = Math.round((item.aN / sum) * 100);
                    return (
                      <div key={item.label} className="stat-row">
                        <div className="stat-row__values">
                          <span className="stat-row__home">{item.a}</span>
                          <span className="stat-row__label">{item.label}</span>
                          <span className="stat-row__away">{item.b}</span>
                        </div>
                        <div className="stat-row__bars" aria-hidden="true">
                          <div className="stat-row__track stat-row__track--left">
                            <span className="stat-row__fill stat-row__fill--home" style={{ width: `${aPct}%` }} />
                          </div>
                          <div className="stat-row__track stat-row__track--right">
                            <span className="stat-row__fill stat-row__fill--away" style={{ width: `${100 - aPct}%` }} />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
