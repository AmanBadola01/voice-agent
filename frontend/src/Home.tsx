import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from './AppContext'
import GlyphMoundVoiceInput, {
  type GlyphMoundInputMode,
  type GlyphMoundVoiceInputHandle,
} from '@/components/ui/glyph-mound-voice-input'
import type { PersonaId } from './mock'

const PERSONA_MOCK_VOICE_PHRASE: Record<PersonaId, string> = {
  support:
    'I was charged twice on my last invoice and I need help getting a refund processed today.',
  tech: 'My VPN keeps disconnecting whenever the laptop wakes from sleep on Windows.',
  sales: 'We are a team of five and I would like pricing for the pro plan and a demo.',
  general:
    'Remind me to send Client 1 the case study, then book a quiet call with Client 2 on Friday.',
}

export function Home() {
  const {
    activePersona,
    personas,
    agentStatus,
    voiceState,
    voiceError,
    apiError,
    liveTurns,
    partialLine,
    ragDocs,
    uploading,
    resumeBanner,
    setActivePersonaId,
    startAgent,
    sendTypedMessage,
    uploadDoc,
    connectVoice,
    disconnectVoice,
    clearApiError,
  } = useApp()

  const [draft, setDraft] = useState('')
  const [personaSelect, setPersonaSelect] = useState(activePersona.id)
  const [inputMode, setInputMode] = useState<GlyphMoundInputMode>('voice')
  const glyphRef = useRef<GlyphMoundVoiceInputHandle>(null)
  const chatScrollRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const hasHistory = liveTurns.length > 0
  const voiceLive = voiceState === 'live' || voiceState === 'connecting'

  useEffect(() => setPersonaSelect(activePersona.id), [activePersona.id])

  useEffect(() => {
    const el = chatScrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [liveTurns, agentStatus, partialLine])

  const voicePhrase = useMemo(() => {
    if (voiceLive) return ''
    const partial = partialLine.trim()
    if (partial) return partial
    return PERSONA_MOCK_VOICE_PHRASE[activePersona.id]
  }, [voiceLive, partialLine, activePersona.id])

  const onPersonaSelect = (id: typeof personaSelect) => {
    setPersonaSelect(id)
    setActivePersonaId(id)
  }

  const submitChat = useCallback(() => {
    const text = draft.trim()
    if (!text) return
    startAgent()
    sendTypedMessage(text)
    setDraft('')
    setInputMode('voice')
  }, [draft, sendTypedMessage, startAgent])

  const onMicPress = useCallback(() => {
    if (voiceState === 'live' || voiceState === 'connecting') disconnectVoice()
    else {
      startAgent()
      connectVoice()
    }
  }, [voiceState, startAgent, connectVoice, disconnectVoice])

  const onVoiceTranscript = useCallback(
    (text: string) => {
      // Safety net: the live mound reports an empty take, and the mic is
      // intercepted above, so anything else is treated as a typed message.
      if (!text.trim() || voiceLive) return
      startAgent()
      sendTypedMessage(text)
    },
    [voiceLive, sendTypedMessage, startAgent],
  )

  const onAttach = () => {
    if (!uploading) fileInputRef.current?.click()
  }

  return (
    <div className={`home-page ${hasHistory ? 'home-page--active' : ''}`}>
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.txt,.docx"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) uploadDoc(f)
          e.target.value = ''
        }}
      />

      {apiError && (
        <div className="home-error" role="alert">
          <span>{apiError}</span>
          <button type="button" onClick={clearApiError} aria-label="Dismiss error">
            ×
          </button>
        </div>
      )}
      {resumeBanner && !apiError && <div className="home-note">{resumeBanner}</div>}
      {voiceState === 'connecting' && <div className="home-note">Connecting to voice…</div>}
      {voiceState === 'error' && voiceError && <div className="home-error" role="alert"><span>{voiceError}</span></div>}
      {uploading && <div className="home-note">Uploading and indexing document…</div>}

      <div className="home-chat-column">
        <div ref={chatScrollRef} className="home-messages" aria-live="polite">
          {liveTurns.map((t) =>
            t.speaker === 'user' ? (
              <div key={t.id} className="home-msg home-msg-user">
                {t.text}
              </div>
            ) : (
              <div key={t.id} className="home-msg home-msg-agent">
                {t.text}
              </div>
            ),
          )}
          {agentStatus === 'thinking' && <div className="home-msg home-msg-agent home-msg-thinking">…</div>}
          {partialLine && <div className="home-msg home-msg-user home-msg-partial">{partialLine}…</div>}
        </div>

        <div className="home-dock">
          {voiceLive && (
            <p className="home-pending-persona">
              Live call — tap the mic to hang up
            </p>
          )}
          <div className={`home-mound-wrap ${!hasHistory && !draft.trim() ? 'home-mound-wrap--idle' : ''}`}>
            <GlyphMoundVoiceInput
              ref={glyphRef}
              variant="glyph"
              autoPlay={false}
              phrase={voicePhrase}
              height="auto"
              placeholder={voiceLive ? 'On a call — speak freely' : 'Tap the key and speak'}
              className="!min-h-0 !bg-transparent px-0"
              onTranscript={onVoiceTranscript}
              onMicPress={onMicPress}
              liveMound={voiceLive}
              inputMode={inputMode}
              onInputModeChange={setInputMode}
              onAttachClick={onAttach}
              chatDraft={draft}
              onChatDraftChange={setDraft}
              onChatSubmit={submitChat}
              chatPlaceholder="Message the agent…"
              assistantOptions={personas.map((p) => ({ value: p.id, label: p.displayName }))}
              assistantValue={personaSelect}
              onAssistantChange={(id) => onPersonaSelect(id as typeof personaSelect)}
              assistantAriaLabel="Assistant"
              attachedDocs={ragDocs} />
          </div>
        </div>
      </div>
    </div>
  )
}
