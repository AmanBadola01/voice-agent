import { useState } from 'react'
import { useApp } from './AppContext'
import { PERSONAS, type PastSession } from './mock'

export function Past() {
  const { pastSessions } = useApp()
  const [detail, setDetail] = useState<PastSession | null>(null)
  const personaName = (id: string) => PERSONAS.find((p) => p.id === id)?.displayName ?? id

  return (
  <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
    <MotionList sessions={pastSessions} personaName={personaName} onOpen={setDetail} />
    {detail && (
      <MotionDetail session={detail} personaName={personaName} onClose={() => setDetail(null)} />
    )}
  </div>
  )
}

function MotionList({
  sessions,
  personaName,
  onOpen,
}: {
  sessions: PastSession[]
  personaName: (id: string) => string
  onOpen: (s: PastSession) => void
}) {
  return (
    <div className="glass" style={{ flex: '1 1 320px', padding: '0.5rem' }}>
      <h2 style={{ margin: '0.5rem 0.75rem', fontSize: '1rem' }}>Previous conversations</h2>
      {sessions.map((s) => (
        <button
          key={s.id}
          type="button"
          className="btn"
          style={{
            display: 'block',
            width: '100%',
            textAlign: 'left',
            marginBottom: '0.35rem',
            padding: '0.75rem',
          }}
          onClick={() => onOpen(s)}
        >
          <div style={{ fontWeight: 600 }}>{personaName(s.personaId)}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
            {new Date(s.startedAt).toLocaleString()} · {s.metrics.duration_s}s · {s.metrics.turns} turns
          </div>
          <div style={{ fontSize: '0.85rem', marginTop: 4 }}>{s.summary.topics}</div>
        </button>
      ))}
    </div>
  )
}

function MotionDetail({
  session,
  personaName,
  onClose,
}: {
  session: PastSession
  personaName: (id: string) => string
  onClose: () => void
}) {
  return (
    <div className="glass" style={{ flex: '2 1 400px', padding: '1rem', maxHeight: '70vh', overflow: 'auto' }}>
      <MotionBtwn onClose={onClose} title={`Session ${session.id}`} />
      <Meta label="Persona" value={personaName(session.personaId)} />
      <Meta label="Duration" value={`${session.metrics.duration_s} seconds`} />
      <Meta label="Avg reply gap" value={`${session.metrics.avg_reply_gap_s}s`} />
      <h3 style={{ fontSize: '0.95rem', marginTop: '1rem' }}>Summary</h3>
      <Block title="Topics" body={session.summary.topics} />
      <Block title="Decisions" body={session.summary.decisions} />
      <Block title="Action items" body={session.summary.actions} />
      <h3 style={{ fontSize: '0.95rem' }}>Transcript</h3>
      {session.turns.map((t) => (
        <div key={t.id} style={{ fontSize: '0.85rem', marginBottom: '0.35rem' }}>
          <span style={{ color: 'var(--muted)' }}>{t.speaker}</span> · {t.text}
        </div>
      ))}
      <p style={{ fontSize: '0.75rem', color: 'var(--muted)', marginTop: '1rem' }}>
        Read-only preview. &ldquo;Continue session&rdquo; will use resume + session_id when backend is wired.
      </p>
    </div>
  )
}

function MotionBtwn({ onClose, title }: { onClose: () => void; title: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <h2 style={{ margin: 0, fontSize: '1rem' }}>{title}</h2>
      <button type="button" className="btn" onClick={onClose}>
        Close
      </button>
    </div>
  )
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <p style={{ margin: '0.25rem 0', fontSize: '0.85rem' }}>
      <span style={{ color: 'var(--muted)' }}>{label}:</span> {value}
    </p>
  )
}

function Block({ title, body }: { title: string; body: string }) {
  return (
    <div style={{ marginBottom: '0.5rem', fontSize: '0.85rem' }}>
      <strong>{title}:</strong> {body}
    </div>
  )
}