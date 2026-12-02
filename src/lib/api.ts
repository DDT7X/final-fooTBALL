import type {
  HealthResponse,
  MatchResponse,
  MatchesResponse,
  PublicConfigResponse,
  StandingsResponse,
} from '../../shared/types';

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, headers: { accept: 'application/json' } });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      /* response had no JSON body */
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export type MatchFilter = 'all' | 'live' | 'upcoming' | 'past';

export const api = {
  health: (signal?: AbortSignal) => getJson<HealthResponse>('/api/health', signal),
  config: (signal?: AbortSignal) => getJson<PublicConfigResponse>('/api/config', signal),

  matches: (params?: { filter?: MatchFilter; q?: string }, signal?: AbortSignal) => {
    const search = new URLSearchParams();
    if (params?.filter && params.filter !== 'all') search.set('filter', params.filter);
    if (params?.q) search.set('q', params.q);
    const qs = search.toString();
    return getJson<MatchesResponse>(qs ? `/api/matches?${qs}` : '/api/matches', signal);
  },

  match: (id: string, signal?: AbortSignal) =>
    getJson<MatchResponse>(`/api/matches/${encodeURIComponent(id)}`, signal),

  standings: (signal?: AbortSignal) => getJson<StandingsResponse>('/api/standings', signal),
};
