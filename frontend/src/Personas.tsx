import { useNavigate } from 'react-router-dom'
import { useApp } from './AppContext'
import type { PersonaId } from './mock'
import { useState } from 'react'

export function Personas() {
  const { personas, setActivePersonaId } = useApp()
  const navigate = useNavigate()
  const [playing, setPlaying] = useState<PersonaId | null>(null)

  const select = (id: PersonaId) => {
    setActivePersonaId(id)
    navigate('/')
  }

  const playMock = (id: PersonaId) => {
    setPlaying(id)
    window.setTimeout(() => setPlaying(null), 1800)
  }

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
        gap: '1rem',
      }}
    >
      {personas.map((p) => (
        <article
          key={p.id}
          className="glass"
          style={{
            padding: '1.25rem',
            transform: 'perspective(800px) rotateX(2deg)',
            transition: 'transform 0.25s, box-shadow 0.25s',
            boxShadow: `0 12px 40px ${p.color}22`,
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = 'perspective(800px) rotateX(0deg) translateY(-6px)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = 'perspective(800px) rotateX(2deg)'
          }}
        >
          <MotionHeader color={p.color} title={p.displayName} />
          <p style={{ color: 'var(--muted)', fontSize: '0.9rem', margin: '0.5rem 0' }}>{p.description}</p>
          <p style={{ fontSize: '0.8rem' }}>
            <strong>Topics:</strong> {p.topics}
          </p>
          <p style={{ fontSize: '0.85rem', fontStyle: 'italic', marginTop: '0.75rem', borderLeft: `3px solid ${p.color}`, paddingLeft: '0.5rem' }}>
            &ldquo;{p.previewLine}&rdquo;
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
            <button type="button" className="btn btn-primary" onClick={() => select(p.id)}>
              Use on Home
            </button>
            <button type="button" className="btn" onClick={() => playMock(p.id)} disabled={playing === p.id}>
              {playing === p.id ? 'Playing…' : 'Play sample'}
            </button>
          </div>
          <p style={{ fontSize: '0.7rem', color: 'var(--muted)', marginTop: '0.5rem' }}>
            Voice: {p.voiceLabel} · sample is mock in preview
          </p>
        </article>
      ))}
    </div>
  )
}

function MotionHeader({ color, title }: { color: string; title: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
      <span className="dot" style={{ width: 12, height: 12, background: color, boxShadow: `0 0 12px ${color}` }} />
      <h2 style={{ margin: 0, fontSize: '1.1rem' }}>{title}</h2>
    </div>
  )
}