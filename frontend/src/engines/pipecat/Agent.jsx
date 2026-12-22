import { useEffect, useRef, useState } from 'react';
import { mapApiTurns } from '../../shared/api-client.js';
import { getSessionById } from '../../shared/sessionsData.js';
import AgentConsole from './AgentConsole.jsx';

export default function AgentSection({
  contextId,
  onClearContext,
  onBrowseSessions,
  persona,
  onSelectPersona,
  onSyncPersona,
}) {
  const [resume, setResume] = useState(null);
  const [loading, setLoading] = useState(Boolean(contextId));
  const [missing, setMissing] = useState(false);
  // Latest-callback refs: the load effect must run only when contextId
  // changes, not when parent callbacks re-render.
  const syncRef = useRef(onSyncPersona);
  syncRef.current = onSyncPersona;
  const personaIdRef = useRef(persona?.id);
  personaIdRef.current = persona?.id;

  useEffect(() => {
    if (!contextId) {
      setResume(null);
      setLoading(false);
      setMissing(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setMissing(false);
    getSessionById(contextId)
      .then((row) => {
        if (cancelled) return;
        if (!row) {
          setMissing(true);
          setResume(null);
          return;
        }
        setResume({
          sessionId: row.id,
          turns: mapApiTurns(row.turns),
        });
        // Sync the voice without clearing the resume context. Never call
        // onSelectPersona here: it resets resumeId and opens a fresh chat.
        if (row.persona_id && row.persona_id !== personaIdRef.current) {
          syncRef.current?.(row.persona_id);
        }
      })
      .catch(() => {
        if (!cancelled) setMissing(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextId]);

  if (loading) {
    return (
      <div className="hero__copy">
        <h1 className="about-title hero__title--in">Your AI agent</h1>
        <p className="hero__sub hero__sub--in">Loading conversation…</p>
      </div>
    );
  }

  if (missing) {
    return (
      <div className="hero__copy">
        <h1 className="about-title hero__title--in">Your AI agent</h1>
        <p className="hero__sub hero__sub--in">
          That past conversation could not be found — pick another one.
        </p>
        <div className="agent-actions">
          <button type="button" className="btn btn--glass" onClick={onBrowseSessions}>
            Browse past sessions
          </button>
          <button type="button" className="btn btn--glass" onClick={onClearContext}>
            Start fresh
          </button>
        </div>
      </div>
    );
  }

  return (
    <AgentConsole
      persona={persona}
      onSelectPersona={onSelectPersona}
      onBrowseSessions={onBrowseSessions}
      resume={resume}
      onClearContext={contextId ? onClearContext : undefined}
    />
  );
}
