import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useFollowing } from '../lib/following';

interface AgentActionItem {
  label: string;
  to: string;
  type?: 'navigate' | 'follow' | 'unfollow';
  teamId?: number;
  teamName?: string;
}

interface AgentMessage {
  id: string;
  role: 'user' | 'agent';
  text: string;
  toolsUsed?: string[];
  actions?: AgentActionItem[];
}

const QUICK_PROMPTS = [
  'Who is top of the Premier League table?',
  'Who are the top goalscorers?',
  'Analyze the next upcoming match',
];

export default function AgentWidget() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<AgentMessage[]>([
    {
      id: 'welcome',
      role: 'agent',
      text: 'Ask me to inspect live matches, win probabilities, the Premier League table, or top scorers.',
    },
  ]);
  const navigate = useNavigate();
  const location = useLocation();
  const { isFollowing, toggle } = useFollowing();
  const matchMatch = location.pathname.match(/^\/match\/([^/]+)$/);
  const currentMatchId = matchMatch ? decodeURIComponent(matchMatch[1]) : undefined;

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || busy) return;

    const userMsg: AgentMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setBusy(true);

    try {
      const history = messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));
      const res = await api.agent(trimmed, {
        matchId: currentMatchId,
        path: location.pathname,
        history,
      });
      for (const act of res.actions) {
        if (act.type === 'follow' && act.teamId && !isFollowing(act.teamId)) {
          toggle(act.teamId);
        } else if (act.type === 'unfollow' && act.teamId && isFollowing(act.teamId)) {
          toggle(act.teamId);
        }
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'agent',
          text: res.reply,
          toolsUsed: res.toolsUsed,
          actions: res.actions,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'agent',
          text: err instanceof Error ? err.message : 'Agent could not complete that request.',
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendPrompt(input);
  };

  return (
    <div className="agent-dock">
      {open ? (
        <section className="agent-panel" aria-label="Premier League AI Agent">
          <header className="agent-panel__head">
            <div>
              <strong>Premier League AI Agent</strong>
              <span>Uses live matches, table &amp; stats tools</span>
            </div>
            <button
              type="button"
              className="btn btn--small btn--ghost"
              onClick={() => setOpen(false)}
              aria-label="Close AI Agent"
            >
              ✕
            </button>
          </header>

          <div className="agent-panel__messages">
            {messages.map((msg) => (
              <div key={msg.id} className={`agent-msg agent-msg--${msg.role}`}>
                {msg.toolsUsed && msg.toolsUsed.length > 0 ? (
                  <div className="agent-msg__tools">
                    {msg.toolsUsed.map((tool) => (
                      <span key={tool} className="agent-tool-pill">
                        ⚡ {tool}
                      </span>
                    ))}
                  </div>
                ) : null}
                <p>{msg.text}</p>
                {msg.actions && msg.actions.length > 0 ? (
                  <div className="agent-msg__actions">
                    {msg.actions.map((action) => (
                      <button
                        key={`${msg.id}-${action.to}`}
                        type="button"
                        className="btn btn--small"
                        onClick={() => {
                          navigate(action.to);
                          setOpen(false);
                        }}
                      >
                        {action.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
            {busy ? (
              <div className="agent-msg agent-msg--agent">
                <p>Running Premier League tools…</p>
              </div>
            ) : null}
          </div>

          <div className="agent-panel__quick">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                className="chip"
                disabled={busy}
                onClick={() => void sendPrompt(q)}
              >
                {q}
              </button>
            ))}
          </div>

          <form className="agent-panel__form" onSubmit={handleSubmit}>
            <input
              type="text"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Ask the Premier League agent…"
              disabled={busy}
            />
            <button type="submit" className="btn btn--small" disabled={busy || !input.trim()}>
              Run
            </button>
          </form>
        </section>
      ) : (
        <button
          type="button"
          className="btn agent-fab"
          onClick={() => setOpen(true)}
          aria-label="Open Premier League AI Agent"
        >
          ⚡ AI Agent
        </button>
      )}
    </div>
  );
}
