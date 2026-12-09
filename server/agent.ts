import type { FootballProvider } from './providers/types.js';

export interface AgentAction {
  label: string;
  to: string;
  type?: 'navigate' | 'follow' | 'unfollow';
  teamId?: number;
  teamName?: string;
}

export interface AgentHistoryItem {
  role: 'user' | 'agent';
  text: string;
}

export interface AgentContext {
  matchId?: string;
  path?: string;
  history?: AgentHistoryItem[];
}

export interface AgentResponse {
  reply: string;
  toolsUsed: string[];
  actions: AgentAction[];
  mode: 'gemini' | 'local-agent';
}

interface ToolResult {
  tool: string;
  data: unknown;
}

async function runTool(
  name: string,
  args: Record<string, unknown>,
  provider: FootballProvider,
): Promise<ToolResult> {
  if (name === 'get_standings') {
    const standings = await provider.getStandings();
    return {
      tool: 'get_standings',
      data: {
        season: standings.seasonName,
        top10: standings.rows.slice(0, 10).map((r) => ({
          pos: r.position,
          teamId: r.team.id,
          team: r.team.name,
          played: r.played,
          won: r.won,
          drawn: r.drawn,
          lost: r.lost,
          gd: r.goalDiff,
          points: r.points,
        })),
        relegationZone: standings.rows.slice(-3).map((r) => ({
          pos: r.position,
          team: r.team.name,
          points: r.points,
        })),
      },
    };
  }

  if (name === 'get_leaders') {
    const leaders = await provider.getLeaders();
    return {
      tool: 'get_leaders',
      data: {
        categories: leaders.categories.map((c) => ({
          name: c.name,
          top5: c.players.slice(0, 5),
        })),
      },
    };
  }

  if (name === 'get_match_details') {
    const matchId = typeof args.matchId === 'string' ? args.matchId : '';
    const match = matchId ? await provider.getMatch(matchId) : null;
    if (!match) return { tool: 'get_match_details', data: { error: 'Match not found' } };
    return {
      tool: 'get_match_details',
      data: {
        id: match.id,
        home: match.home.name,
        away: match.away.name,
        status: match.status,
        score: match.score,
        kickoff: match.kickoff,
        venue: match.venue,
        probabilities: match.probabilities,
        topStats: (match.statistics ?? []).slice(0, 6),
        h2h: match.headToHead?.summary,
      },
    };
  }

  // Default: get_matches
  const filter = typeof args.filter === 'string' ? args.filter : 'all';
  const club = typeof args.club === 'string' ? args.club.trim().toLowerCase() : '';
  let matches = await provider.getMatches();
  if (filter === 'live') matches = matches.filter((m) => m.status === 'live');
  else if (filter === 'upcoming') matches = matches.filter((m) => m.status === 'scheduled');
  else if (filter === 'past') matches = matches.filter((m) => m.status === 'finished');

  if (club) {
    matches = matches.filter(
      (m) => m.home.name.toLowerCase().includes(club) || m.away.name.toLowerCase().includes(club),
    );
  }

  return {
    tool: 'get_matches',
    data: matches.slice(0, 8).map((m) => ({
      id: m.id,
      home: m.home.name,
      homeId: m.home.id,
      away: m.away.name,
      awayId: m.away.id,
      status: m.status,
      score: m.score,
      kickoff: m.kickoff,
    })),
  };
}

async function runGeminiAgent(prompt: string, provider: FootballProvider, apiKey: string): Promise<AgentResponse> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;

  const tools = [
    {
      functionDeclarations: [
        {
          name: 'get_matches',
          description: 'Fetch Premier League matches, optionally filtered by status (all, live, upcoming, past) and club name.',
          parameters: {
            type: 'OBJECT',
            properties: {
              filter: { type: 'STRING', description: 'all, live, upcoming, or past' },
              club: { type: 'STRING', description: 'Optional club name substring' },
            },
          },
        },
        {
          name: 'get_match_details',
          description: 'Fetch detailed probabilities, xG, statistics, and head-to-head for a specific match ID.',
          parameters: {
            type: 'OBJECT',
            properties: {
              matchId: { type: 'STRING', description: 'The match ID from get_matches' },
            },
            required: ['matchId'],
          },
        },
        {
          name: 'get_standings',
          description: 'Fetch the current Premier League standings table.',
          parameters: { type: 'OBJECT', properties: {} },
        },
        {
          name: 'get_leaders',
          description: 'Fetch Premier League top goalscorers and assist leaders.',
          parameters: { type: 'OBJECT', properties: {} },
        },
      ],
    },
    {
      googleSearch: {},
    },
  ];

  const contents: Array<Record<string, unknown>> = [
    {
      role: 'user',
      parts: [{ text: prompt }],
    },
  ];

  const toolsUsed: string[] = [];
  const actions: AgentAction[] = [];

  for (let step = 0; step < 4; step += 1) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: 'You are the FullTime Premier League AI Agent. Always use your tools to inspect real Premier League data first, then give a short, simple, plain-English answer in 1-2 sentences without jargon or long lists.',
            },
          ],
        },
        contents,
        tools,
      }),
    });

    if (!res.ok) {
      throw new Error(`Gemini API HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
    };

    const parts = json.candidates?.[0]?.content?.parts ?? [];
    const calls = parts.filter((p) => p.functionCall);

    if (calls.length === 0) {
      const text = parts
        .map((p) => p.text ?? '')
        .join('')
        .trim();
      return {
        reply: text || 'I checked the latest Premier League data.',
        toolsUsed: Array.from(new Set(toolsUsed)),
        actions,
        mode: 'gemini',
      };
    }

    contents.push({ role: 'model', parts });

    const responseParts: Array<Record<string, unknown>> = [];
    for (const part of calls) {
      const fc = part.functionCall!;
      toolsUsed.push(fc.name);
      const result = await runTool(fc.name, fc.args ?? {}, provider);
      if (fc.name === 'get_standings') actions.push({ label: 'Open Table →', to: '/table' });
      if (fc.name === 'get_leaders') actions.push({ label: 'Open Leaders →', to: '/leaders' });
      if (fc.name === 'get_match_details' && typeof fc.args?.matchId === 'string') {
        actions.push({ label: 'Open Match Detail →', to: `/match/${encodeURIComponent(fc.args.matchId)}` });
      }
      responseParts.push({
        functionResponse: {
          name: fc.name,
          response: { result: result.data },
        },
      });
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  return {
    reply: 'I gathered the latest Premier League data for you.',
    toolsUsed: Array.from(new Set(toolsUsed)),
    actions,
    mode: 'gemini',
  };
}

async function runLocalAgent(
  prompt: string,
  provider: FootballProvider,
  context?: AgentContext,
): Promise<AgentResponse> {
  const q = prompt.toLowerCase();
  const toolsUsed: string[] = [];
  const actions: AgentAction[] = [];

  const CLUB_ALIASES: Array<[RegExp, string]> = [
    [/\bmanchester\s+united\b|\bman\s*utd\b|\bman\s*united\b|\bmun\b/i, 'manchester united'],
    [/\bmanchester\s+city\b|\bman\s*city\b|\bmci\b|\bmnc\b/i, 'manchester city'],
    [/\bspurs\b|\btottenham\b/i, 'tottenham'],
    [/\bwolves\b|\bwolverhampton\b/i, 'wolverhampton'],
    [/\bgunners\b|\barsenal\b/i, 'arsenal'],
    [/\bvilla\b|\baston villa\b/i, 'aston villa'],
    [/\bforest\b|\bnottingham\b/i, 'nottingham forest'],
    [/\bpalace\b|\bcrystal palace\b/i, 'crystal palace'],
    [/\bnewcastle\b/i, 'newcastle'],
    [/\bwest ham\b/i, 'west ham'],
    [/\bbrighton\b/i, 'brighton'],
    [/\bliverpool\b/i, 'liverpool'],
    [/\bchelsea\b/i, 'chelsea'],
    [/\beverton\b/i, 'everton'],
    [/\bfulham\b/i, 'fulham'],
    [/\bbrentford\b/i, 'brentford'],
    [/\bbournemouth\b/i, 'bournemouth'],
    [/\bsunderland\b/i, 'sunderland'],
    [/\bleeds\b/i, 'leeds'],
    [/\bhull\b/i, 'hull'],
    [/\bipswich\b/i, 'ipswich'],
    [/\bcoventry\b/i, 'coventry'],
  ];
  const matchedAlias =
    CLUB_ALIASES.find(([re]) => re.test(prompt))?.[1] ??
    (context?.history
      ?.slice(-4)
      .reverse()
      .map((h) => CLUB_ALIASES.find(([re]) => re.test(h.text))?.[1])
      .find(Boolean));

  // 0. Follow / Unfollow club app action
  const wantsFollow = /\b(follow|add\s+to\s+favou?rites?|star)\b/i.test(prompt);
  const wantsUnfollow = /\b(unfollow|remove\s+from\s+favou?rites?|unstar)\b/i.test(prompt);
  if ((wantsFollow || wantsUnfollow) && matchedAlias) {
    const standings = await provider.getStandings();
    toolsUsed.push('get_standings');
    const row = standings.rows.find((r) => r.team.name.toLowerCase().includes(matchedAlias));
    if (row) {
      const isUnfollow = wantsUnfollow;
      return {
        reply: isUnfollow
          ? `Removed ${row.team.name} from your favourites.`
          : `Added ${row.team.name} to your favourites.`,
        toolsUsed,
        actions: [
          {
            label: isUnfollow ? `Unfollow ${row.team.shortName}` : `★ Follow ${row.team.shortName}`,
            to: `/?club=${row.team.id}`,
            type: isUnfollow ? 'unfollow' : 'follow',
            teamId: row.team.id,
            teamName: row.team.name,
          },
        ],
        mode: 'local-agent',
      };
    }
  }

  // 1. Position / Points / Table / Standings query
  if (
    q.includes('position') ||
    q.includes('rank') ||
    q.includes('point') ||
    q.includes('pts') ||
    q.includes('table') ||
    q.includes('standing') ||
    q.includes('title') ||
    q.includes('relegation')
  ) {
    const standings = await provider.getStandings();
    toolsUsed.push('get_standings');
    actions.push({ label: 'View Full Table →', to: '/table' });

    if (matchedAlias) {
      const row = standings.rows.find((r) => r.team.name.toLowerCase().includes(matchedAlias));
      if (row) {
        return {
          reply: `${row.team.name} are ${row.position}${row.position === 1 ? 'st' : row.position === 2 ? 'nd' : row.position === 3 ? 'rd' : 'th'} with ${row.points} points (${row.won}W ${row.drawn}D ${row.lost}L, GD ${row.goalDiff > 0 ? `+${row.goalDiff}` : row.goalDiff}).`,
          toolsUsed,
          actions,
          mode: 'local-agent',
        };
      }
    }

    const first = standings.rows[0];
    const second = standings.rows[1];
    const reply = first
      ? second
        ? `${first.team.name} are 1st with ${first.points} points (${second.team.name} are 2nd with ${second.points} points).`
        : `${first.team.name} are 1st with ${first.points} points.`
      : 'Standings are unavailable right now.';
    return { reply, toolsUsed, actions, mode: 'local-agent' };
  }

  // 2. Season Top Scorer / Assists query
  if (
    (q.includes('top') && (q.includes('scorer') || q.includes('assist'))) ||
    q.includes('most assists') ||
    q.includes('most goals') ||
    q.includes('golden boot') ||
    q.includes('leader')
  ) {
    const leaders = await provider.getLeaders();
    toolsUsed.push('get_leaders');
    actions.push({ label: 'View Season Leaders →', to: '/leaders' });

    if (q.includes('assist')) {
      const assists = leaders.categories.find((c) => c.name.toLowerCase().includes('assist'))?.players.slice(0, 3) ?? [];
      const top = assists[0];
      const rest = assists.slice(1).map((p) => `${p.name} (${p.value})`).join(' and ');
      return {
        reply: top
          ? rest
            ? `${top.name} leads the Premier League in assists with ${top.value}, followed by ${rest}.`
            : `${top.name} leads in assists with ${top.value}.`
          : 'Assist stats are unavailable right now.',
        toolsUsed,
        actions,
        mode: 'local-agent',
      };
    }

    const goals = leaders.categories.find((c) => c.name.toLowerCase().includes('goal'))?.players.slice(0, 3) ?? [];
    const top = goals[0];
    const rest = goals.slice(1).map((p) => `${p.name} (${p.value})`).join(' and ');
    const reply = top
      ? rest
        ? `${top.name} leads the Golden Boot with ${top.value} goals, followed by ${rest}.`
        : `${top.name} leads with ${top.value} goals.`
      : 'Top scorer stats are unavailable right now.';
    return { reply, toolsUsed, actions, mode: 'local-agent' };
  }

  // 3. Match-specific questions (who scored, keeper saves, stats, next/past/live match)
  const wantsSaves = /\b(save|saves|keeper|goalkeeper)\b/i.test(prompt);
  const wantsScorers = /\b(who\s+score|who\s+scored|scorers|goals\s+in\s+this)\b/i.test(prompt);

  let targetId = context?.matchId;
  let targetMatch = targetId && !matchedAlias ? await provider.getMatch(targetId) : null;

  if (!targetMatch) {
    const allMatches = await provider.getMatches();
    toolsUsed.push('get_matches');

    const matchedClubs = CLUB_ALIASES.filter(([re]) => re.test(prompt)).map(([, name]) => name);
    const matchesClub = (m: { home: { name: string; shortName: string }; away: { name: string; shortName: string } }) => {
      if (matchedClubs.length >= 2) {
        const h = m.home.name.toLowerCase();
        const a = m.away.name.toLowerCase();
        return (
          (h.includes(matchedClubs[0]) && a.includes(matchedClubs[1])) ||
          (h.includes(matchedClubs[1]) && a.includes(matchedClubs[0]))
        );
      }
      return matchedAlias
        ? m.home.name.toLowerCase().includes(matchedAlias) || m.away.name.toLowerCase().includes(matchedAlias)
        : q.includes(m.home.name.toLowerCase()) ||
          q.includes(m.away.name.toLowerCase()) ||
          q.includes(m.home.shortName.toLowerCase()) ||
          q.includes(m.away.shortName.toLowerCase());
    };

    const clubMatches = allMatches.filter(matchesClub);

    if (matchedAlias && clubMatches.length === 0) {
      return {
        reply: `No Premier League fixtures found for ${matchedAlias} in the current schedule window.`,
        toolsUsed,
        actions: [{ label: 'Browse Matches →', to: '/' }],
        mode: 'local-agent',
      };
    }

    if (clubMatches.length === 0 && !/\b(match|fixture|next|live|past|upcoming|score|save|keeper)\b/i.test(prompt)) {
      const wiki = await searchOpenWeb(prompt);
      if (wiki) {
        toolsUsed.push('open_web_search');
        return { reply: wiki, toolsUsed, actions: [], mode: 'local-agent' };
      }
    }

    const pool = clubMatches.length > 0 ? clubMatches : allMatches;
    const wantsNext = /\b(next|upcoming|fixture|schedule|soon)\b/i.test(prompt);
    const wantsPast = /\b(last|past|previous|recent|result)\b/i.test(prompt) || wantsScorers || wantsSaves;
    const wantsLive = /\b(live|now|playing)\b/i.test(prompt);

    const upcomingPool = pool
      .filter((m) => m.status === 'scheduled')
      .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
    const pastPool = pool
      .filter((m) => m.status === 'finished')
      .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff));
    const livePool = pool.filter((m) => m.status === 'live');

    const picked = wantsNext
      ? (upcomingPool[0] ?? livePool[0] ?? pastPool[0])
      : wantsPast
        ? (pastPool[0] ?? livePool[0] ?? upcomingPool[0])
        : wantsLive
          ? (livePool[0] ?? upcomingPool[0] ?? pastPool[0])
          : (livePool[0] ?? upcomingPool[0] ?? pastPool[0]);

    if (picked) {
      targetMatch = await provider.getMatch(picked.id);
    }
  }

  if (!targetMatch) {
    return {
      reply: 'No matching Premier League fixture was found.',
      toolsUsed,
      actions: [{ label: 'Browse Matches →', to: '/' }],
      mode: 'local-agent',
    };
  }

  toolsUsed.push('get_match_details');
  actions.push({
    label: `Open ${targetMatch.home.shortName} vs ${targetMatch.away.shortName} →`,
    to: `/match/${encodeURIComponent(targetMatch.id)}`,
  });

  if (wantsSaves) {
    const savesStat = (targetMatch.statistics ?? []).find((s) => s.label.toLowerCase().includes('save'));
    if (savesStat) {
      return {
        reply: `Goalkeeper saves in ${targetMatch.home.name} vs ${targetMatch.away.name}: ${targetMatch.home.name} ${savesStat.home}, ${targetMatch.away.name} ${savesStat.away}.`,
        toolsUsed,
        actions,
        mode: 'local-agent',
      };
    }
    return {
      reply: `Save stats aren't recorded yet for ${targetMatch.home.name} vs ${targetMatch.away.name}.`,
      toolsUsed,
      actions,
      mode: 'local-agent',
    };
  }

  if (wantsScorers) {
    const goals = targetMatch.events.filter((e) => e.type === 'goal');
    if (goals.length === 0) {
      return {
        reply:
          targetMatch.status === 'scheduled'
            ? `${targetMatch.home.name} vs ${targetMatch.away.name} hasn't kicked off yet.`
            : `No goals were scored in ${targetMatch.home.name} vs ${targetMatch.away.name}.`,
        toolsUsed,
        actions,
        mode: 'local-agent',
      };
    }
    const list = goals.map((g) => `${g.player} (${g.minute}')`).join(', ');
    return {
      reply: `Goalscorers in ${targetMatch.home.name} ${targetMatch.score.home ?? 0}–${targetMatch.score.away ?? 0} ${targetMatch.away.name}: ${list}.`,
      toolsUsed,
      actions,
      mode: 'local-agent',
    };
  }

  const prob = targetMatch.probabilities;
  const probLine = prob
    ? ` ${targetMatch.home.name} have a ${prob.homeWin}% chance to win (Draw ${prob.draw}%, ${targetMatch.away.name} ${prob.awayWin}%).`
    : '';
  const scoreLine =
    targetMatch.status === 'scheduled'
      ? `Next up: ${targetMatch.home.name} vs ${targetMatch.away.name}.`
      : `${targetMatch.home.name} ${targetMatch.score.home ?? 0}–${targetMatch.score.away ?? 0} ${targetMatch.away.name} (${targetMatch.statusShort}).`;

  return {
    reply: `${scoreLine}${probLine}`,
    toolsUsed,
    actions,
    mode: 'local-agent',
  };
}

export interface AgentContext {
  matchId?: string;
  path?: string;
}

async function searchOpenWeb(query: string): Promise<string | null> {
  try {
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query.trim())}`;
    const res = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(5_000),
    });
    if (res.ok) {
      const data = (await res.json()) as { extract?: string };
      if (data.extract) {
        const firstTwo = data.extract.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ');
        if (firstTwo) return firstTwo;
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

export async function runFootballAgent(
  prompt: string,
  provider: FootballProvider,
  context?: AgentContext,
): Promise<AgentResponse> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    try {
      const contextualPrompt = context?.matchId
        ? `[User is currently viewing matchId=${context.matchId}] ${prompt}`
        : prompt;
      return await runGeminiAgent(contextualPrompt, provider, geminiKey);
    } catch {
      /* fallback to local tool-calling agent if Gemini key fails or quota is exhausted */
    }
  }
  return runLocalAgent(prompt, provider, context);
}
