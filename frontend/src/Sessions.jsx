import { useEffect, useState } from 'react';
import { health } from './api-client.js';
import { getSessions, getSessionById, PERSONA_NAMES } from './sessionsData.js';

function personaName(id) {
  return PERSONA_NAMES[id] || 'Voice agent';
}

function fmtDate(iso) {
  if (!iso) return 'Unknown date';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown date';
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function fmtDuration(s) {
  if (s == null) return '';
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return m > 0 ? ` · ${m}m ${sec}s` : ` · ${sec}s`;
}

export default function SessionsSection({ onResume }) {
  const [selectedId, setSelectedId] = useState(null);
  const [sessions, setSessions] = useState(null);
  const [error, setError] = useState('');
  const [apiHealth, setApiHealth] = useState(null);

  useEffect(() => {
    health()
      .then((h) => setApiHealth(h))
      .catch(() => setApiHealth(null));
    getSessions()
      .then(setSessions)
      .catch(() => {
        setError('Could not load sessions — is the memory API running on port 8000?');
        setSessions([]);
      });
  }, []);

  if (selectedId) {
    return <SessionDetail id={selectedId} onBack={() => setSelectedId(null)} onResume={onResume} />;
  }

  if (sessions === null) {
    return (
      <div className="hero__copy">
        <h1 className="about-title hero__title--in">Past sessions</h1>
        <p className="hero__sub hero__sub--in">Loading conversations…</p>
      </div>
    );
  }

  return (
    <div className="hero__copy">
      <h1 className="about-title hero__title--in">Past sessions</h1>
      <p className="hero__sub hero__sub--in">
        Every conversation with your agents lives here — pick one to re-read it.
      </p>
      {apiHealth && (
        <p className="sess-meta">
          API ok · {apiHealth.sessions ?? 0} session{apiHealth.sessions === 1 ? '' : 's'} stored
        </p>
      )}
      {error && <p className="ac-error">{error}</p>}
      {sessions.length === 0 ? (
        <div className="about-panel">
          <p className="sess-empty">No conversations yet — finish a call and it will show up here.</p>
        </div>
      ) : (
        <div className="sess-grid">
          {sessions.map((s) => (
            <div key={s.id} className="sess-card">
              <button type="button" className="sess-open" onClick={() => setSelectedId(s.id)}>
                <span className="sess-persona">{personaName(s.persona_id)}</span>
                <span className="sess-date">{fmtDate(s.started_at)}</span>
                {s.turn_count != null && <span className="sess-meta">{s.turn_count} turns</span>}
              </button>
              <button type="button" className="sess-resume" onClick={() => onResume(s.id)}>
                ↺ Resume
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SessionDetail({ id, onBack, onResume }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
    setLoading(true);
    getSessionById(id)
      .then((row) => {
        if (!row) setMissing(true);
        else setData(row);
      })
      .catch(() => setMissing(true))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <div className="hero__copy">
        <button type="button" className="sess-back" onClick={onBack}>
          ← All sessions
        </button>
        <p className="sess-empty">Loading…</p>
      </div>
    );
  }

  if (missing || !data) {
    return (
      <div className="hero__copy">
        <button type="button" className="sess-back" onClick={onBack}>
          ← All sessions
        </button>
        <div className="about-panel">
          <p className="sess-empty">That conversation could not be found.</p>
        </div>
      </div>
    );
  }

  const turns = data.turns || [];
  const metrics = data.metrics || {};
  const turnCount = metrics.turns ?? data.turn_count ?? turns.length;

  return (
    <div className="hero__copy">
      <button type="button" className="sess-back" onClick={onBack}>
        ← All sessions
      </button>
      <h1 className="about-title hero__title--in">{personaName(data.persona_id)}</h1>
      <p className="hero__sub hero__sub--in">
        {fmtDate(data.started_at)} · {turnCount} turns{fmtDuration(metrics.duration_s)}
      </p>
      <div className="agent-actions">
        <button type="button" className="btn btn--glass" onClick={() => onResume(id)}>
          ↺ Resume this conversation
        </button>
      </div>
      <div className="about-panel">
        <h2>Summary</h2>
        {data.summary ? (
          <p className="sess-summary">{data.summary}</p>
        ) : (
          <p className="sess-empty">Summary is still being written — check back soon.</p>
        )}
      </div>
      {metrics && Object.keys(metrics).length > 0 && (
        <div className="about-panel">
          <h2>Metrics</h2>
          <ul className="about-rows">
            {metrics.turns != null && (
              <li>
                <b>Turns</b>
                <span>{metrics.turns}</span>
              </li>
            )}
            {metrics.duration_s != null && (
              <li>
                <b>Duration</b>
                <span>{fmtDuration(metrics.duration_s).replace(/^ · /, '')}</span>
              </li>
            )}
          </ul>
        </div>
      )}
      <div className="about-panel">
        <h2>Conversation · {turnCount} turns</h2>
        {turns.length === 0 ? (
          <p className="sess-empty">No turns saved for this call.</p>
        ) : (
          <div className="sess-turns">
            {turns.map((t, i) => (
              <div
                key={t.id || i}
                className={t.speaker === 'user' ? 'sess-turn sess-turn--you' : 'sess-turn sess-turn--agent'}
              >
                <span className="sess-who">{t.speaker === 'user' ? 'You' : 'Agent'}</span>
                <p className="sess-bubble">{t.text}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
