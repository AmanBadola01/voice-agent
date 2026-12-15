import GradientBackgroundDemo from '@/components/gradient-background-demo'

export function About() {
  return (
    <div className="glass" style={{ padding: '1.5rem', maxWidth: 720 }}>
      <h1 style={{ marginTop: 0, fontSize: '1.35rem' }}>Voice Agent</h1>
      <p>
        Browser voice call-center assistant built for Assignment 15 — Pipecat WebRTC voice, four personas, RAG over your
        documents, and SQLite session memory with post-call summaries.
      </p>

      <h2>Why it exists</h2>
      <p>
        Low-latency spoken support without a phone line: users talk naturally, see live text, optionally type or attach
        docs, and review past calls with structured summaries.
      </p>

      <h2>Conversation flow</h2>
      <ol style={{ lineHeight: 1.7 }}>
        <li>Microphone audio over WebRTC (SmallWebRTC)</li>
        <li>Groq Whisper speech-to-text</li>
        <li>Gemini generates a short spoken reply</li>
        <li>Kokoro text-to-speech (local voice per persona)</li>
        <li>Turns saved to SQLite; RAG chunks injected when relevant</li>
        <li>On disconnect → Groq summary + duration / latency stats</li>
      </ol>

      <h2>Tech stack</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
        {['Pipecat', 'Groq', 'Gemini', 'Kokoro', 'ChromaDB', 'SQLite', 'FastAPI', 'React + Vite'].map((t) => (
          <span key={t} className="persona-chip">
            {t}
          </span>
        ))}
      </div>

      <h2 style={{ marginTop: '1.25rem' }}>Oceanic shimmer surface</h2>
      <p style={{ color: 'var(--muted)', fontSize: '0.9rem', marginBottom: '0.75rem' }}>
        App-wide background from <code>@/components/ui/oceanic-shimmer</code>. Isolated preview tile below:
      </p>
      <GradientBackgroundDemo />

      <h2 style={{ marginTop: '1.25rem' }}>This preview</h2>
      <p style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
        3D orb and layouts are front-end only. No API keys, mic, or WebRTC until you connect the backend in a later phase.
      </p>
    </div>
  )
}
