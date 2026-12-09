import type {
  HealthResponse,
  LeadersResponse,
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
  leaders: (signal?: AbortSignal) => getJson<LeadersResponse>('/api/leaders', signal),

  agent: async (
    prompt: string,
    context?: {
      matchId?: string;
      path?: string;
      history?: Array<{ role: 'user' | 'agent'; text: string }>;
    },
    signal?: AbortSignal,
  ) => {
    const response = await fetch('/api/agent', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ prompt, ...context }),
    });
    if (!response.ok) {
      throw new Error(`Agent request failed (${response.status})`);
    }
    return (await response.json()) as {
      reply: string;
      toolsUsed: string[];
      actions: Array<{
        label: string;
        to: string;
        type?: 'navigate' | 'follow' | 'unfollow';
        teamId?: number;
        teamName?: string;
      }>;
      mode: 'gemini' | 'local-agent';
    };
  },
};
