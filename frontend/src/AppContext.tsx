import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { MOCK_PAST, PERSONAS, type PersonaId, type Turn } from './mock'
import { ApiError, api, BOT_URL, type ServerTurn } from './lib/api'
import { VoiceClient, type VoiceEvent } from './lib/voice'

export type AgentStatus = 'idle' | 'listening' | 'thinking' | 'speaking' | 'muted'
export type VoiceState = 'idle' | 'connecting' | 'live' | 'error'

const STORED_SESSION_KEY = 'voice-agent.session-id'

type AppState = {
  activePersonaId: PersonaId
  isLive: boolean
  agentStatus: AgentStatus
  voiceState: VoiceState
  voiceError: string | null
  apiError: string | null
  liveTurns: Turn[]
  partialLine: string
  ragDocs: string[]
  uploading: boolean
  resumeBanner: string | null
  sessionId: string | null
}

type AppContextValue = AppState & {
  personas: typeof PERSONAS
  pastSessions: typeof MOCK_PAST
  activePersona: (typeof PERSONAS)[number]
  setActivePersonaId: (id: PersonaId) => void
  startAgent: () => void
  stopAgent: () => void
  toggleMute: () => void
  sendTypedMessage: (text: string) => void
  uploadDoc: (file: File) => void
  connectVoice: () => void
  disconnectVoice: () => void
  clearApiError: () => void
  resumeSession: (id: string) => void
}

const AppContext = createContext<AppContextValue | null>(null)

let turnSeq = 0
function nextId() {
  turnSeq += 1
  return `live-${turnSeq}`
}

function loadStoredSession(): string | null {
  try {
    return window.localStorage.getItem(STORED_SESSION_KEY)
  } catch {
    return null
  }
}

function saveStoredSession(id: string) {
  try {
    window.localStorage.setItem(STORED_SESSION_KEY, id)
  } catch {
    // Private mode; the session simply won't survive a reload.
  }
}

function forgetStoredSession() {
  try {
    window.localStorage.removeItem(STORED_SESSION_KEY)
  } catch {
    // Nothing stored.
  }
}

function friendlyError(err: unknown): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error && err.message) return err.message
  return 'Something went wrong.'
}

function serverTurn(t: ServerTurn): Turn {
  // The backend stores no channel; resumed turns render like voice turns.
  return {
    id: `srv-${t.id}`,
    speaker: t.speaker,
    text: t.text,
    channel: 'voice',
    at: t.started_at,
  }
}

function joinSentence(turn: string, sentence: string): string {
  if (!turn) return sentence
  const glued = /\s$/.test(turn) || /^\s/.test(sentence)
  return glued ? turn + sentence : turn + ' ' + sentence
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [activePersonaId, setActivePersonaIdState] = useState<PersonaId>('general')
  const [isLive, setIsLive] = useState(false)
  const [agentStatus, setAgentStatus] = useState<AgentStatus>('idle')
  const [voiceState, setVoiceState] = useState<VoiceState>('idle')
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const [apiError, setApiError] = useState<string | null>(null)
  const [liveTurns, setLiveTurns] = useState<Turn[]>([])
  const [partialLine, setPartialLine] = useState('')
  const [ragDocs, setRagDocs] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const [resumeBanner, setResumeBanner] = useState<string | null>(null)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [voice] = useState(() => new VoiceClient())

  // Latest-value mirrors for async callbacks.
  const activePersonaIdRef = useRef(activePersonaId)
  activePersonaIdRef.current = activePersonaId
  const isLiveRef = useRef(isLive)
  isLiveRef.current = isLive
  const agentStatusRef = useRef(agentStatus)
  agentStatusRef.current = agentStatus
  const voiceStateRef = useRef(voiceState)
  voiceStateRef.current = voiceState
  const sessionIdRef = useRef<string | null>(null)
  const sessionPersonaRef = useRef<PersonaId | null>(null)
  const sendingRef = useRef(false)
  const openBotTurnRef = useRef<string | null>(null)

  const activePersona = PERSONAS.find((p) => p.id === activePersonaId)!

  const appendTurn = useCallback((turn: Omit<Turn, 'id'>) => {
    const id = nextId()
    setLiveTurns((t) => [...t, { ...turn, id }])
    return id
  }, [])

  const appendSystemNote = useCallback(
    (text: string) => {
      appendTurn({
        speaker: 'assistant',
        text,
        channel: 'typed',
        personaId: activePersonaIdRef.current,
        at: new Date().toISOString(),
      })
    },
    [appendTurn],
  )

  const personaName = useCallback((id: PersonaId) => {
    return PERSONAS.find((p) => p.id === id)?.displayName ?? id
  }, [])

  // A session whose stored persona matches the active one, creating it when
  // needed. Returns null (and sets apiError) when the backend is down.
  const ensureSession = useCallback(async (personaId: PersonaId): Promise<string | null> => {
    if (sessionIdRef.current && sessionPersonaRef.current === personaId) {
      return sessionIdRef.current
    }
    try {
      const info = await api.createSession(personaId)
      sessionIdRef.current = info.session_id
      sessionPersonaRef.current = info.persona_id
      setSessionId(info.session_id)
      setResumeBanner(null)
      saveStoredSession(info.session_id)
      return info.session_id
    } catch (err) {
      setApiError(friendlyError(err))
      return null
    }
  }, [])

  const handleVoiceEvent = useCallback(
    (event: VoiceEvent) => {
      const muted = agentStatusRef.current === 'muted'
      const live = voiceStateRef.current === 'live'
      switch (event.type) {
        case 'state':
          if (event.state === 'ready') {
            setVoiceState('live')
            setVoiceError(null)
            if (!muted) setAgentStatus('listening')
          } else if (event.state === 'connecting') {
            setVoiceState('connecting')
          } else if (event.state === 'error') {
            setVoiceState('error')
            setVoiceError(event.message ?? 'Voice call failed.')
            openBotTurnRef.current = null
            if (!muted) setAgentStatus(isLiveRef.current ? 'listening' : 'idle')
          } else {
            setVoiceState('idle')
            openBotTurnRef.current = null
            setPartialLine('')
            if (!muted) setAgentStatus(isLiveRef.current ? 'listening' : 'idle')
          }
          break
        case 'userText':
          if (event.final) {
            setPartialLine('')
            if (event.text.trim()) {
              appendTurn({
                speaker: 'user',
                text: event.text.trim(),
                channel: 'voice',
                at: new Date().toISOString(),
              })
            }
          } else {
            setPartialLine(event.text)
          }
          break
        case 'botText': {
          // The server sends one event per spoken sentence; they accumulate
          // into a single turn until the bot stops speaking.
          const openId = openBotTurnRef.current
          if (openId) {
            setLiveTurns((turns) =>
              turns.map((t) => (t.id === openId ? { ...t, text: joinSentence(t.text, event.text) } : t)),
            )
          } else {
            openBotTurnRef.current = appendTurn({
              speaker: 'assistant',
              text: event.text,
              channel: 'voice',
              personaId: activePersonaIdRef.current,
              at: new Date().toISOString(),
            })
          }
          break
        }
        case 'userSpeaking':
          if (!muted && event.speaking && live) setAgentStatus('listening')
          break
        case 'botSpeaking':
          if (!muted && live) setAgentStatus(event.speaking ? 'speaking' : 'listening')
          if (!event.speaking) openBotTurnRef.current = null
          break
      }
    },
    [appendTurn],
  )

  const startAgent = useCallback(() => {
    setIsLive(true)
    if (voiceStateRef.current !== 'live') setAgentStatus('listening')
    void ensureSession(activePersonaIdRef.current)
  }, [ensureSession])

  const stopAgent = useCallback(() => {
    void voice.disconnect()
    openBotTurnRef.current = null
    setVoiceState('idle')
    setPartialLine('')
    setIsLive(false)
    setAgentStatus('idle')
  }, [voice])

  const toggleMute = useCallback(() => {
    const muted = agentStatusRef.current === 'muted'
    if (voiceStateRef.current === 'live') voice.setMicEnabled(muted)
    setAgentStatus(muted ? (isLiveRef.current ? 'listening' : 'idle') : 'muted')
  }, [voice])

  const sendTypedMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim()
      if (!trimmed || sendingRef.current) return
      void (async () => {
        const sid = await ensureSession(activePersonaIdRef.current)
        if (!sid) return
        sendingRef.current = true
        setIsLive(true)
        const voiceLive = voiceStateRef.current === 'live'
        if (!voiceLive) {
          setAgentStatus('thinking')
          setPartialLine('')
        }
        setLiveTurns((t) => [
          ...t,
          {
            id: nextId(),
            speaker: 'user',
            text: trimmed,
            channel: 'typed',
            at: new Date().toISOString(),
          },
        ])
        try {
          const { reply } = await api.chat(sid, trimmed)
          setLiveTurns((t) => [
            ...t,
            {
              id: nextId(),
              speaker: 'assistant',
              text: reply,
              channel: 'typed',
              personaId: activePersonaIdRef.current,
              at: new Date().toISOString(),
            },
          ])
          if (!voiceLive) setAgentStatus('listening')
        } catch (err) {
          setApiError(friendlyError(err))
          if (!voiceLive) setAgentStatus('listening')
        } finally {
          sendingRef.current = false
        }
      })()
    },
    [ensureSession],
  )

  const uploadDoc = useCallback((file: File) => {
    void (async () => {
      setUploading(true)
      try {
        await api.uploadDocument(file)
        const docs = await api.listDocuments()
        setRagDocs(docs.documents.map((d) => d.name))
      } catch (err) {
        setApiError(friendlyError(err))
      } finally {
        setUploading(false)
      }
    })()
  }, [])

  const connectVoice = useCallback(() => {
    const state = voiceStateRef.current
    if (state === 'connecting' || state === 'live') return
    void (async () => {
      const sid = await ensureSession(activePersonaIdRef.current)
      if (!sid) return
      setIsLive(true)
      setVoiceError(null)
      setVoiceState('connecting')
      try {
        await voice.connect(
          BOT_URL,
          { persona_id: activePersonaIdRef.current, session_id: sid },
          handleVoiceEvent,
        )
      } catch {
        // The error state was already emitted to handleVoiceEvent.
      }
    })()
  }, [ensureSession, handleVoiceEvent, voice])

  const disconnectVoice = useCallback(() => {
    void voice.disconnect().finally(() => {
      setVoiceState('idle')
      openBotTurnRef.current = null
      setPartialLine('')
      if (agentStatusRef.current !== 'muted') {
        setAgentStatus(isLiveRef.current ? 'listening' : 'idle')
      }
    })
  }, [voice])

  const setActivePersonaId = useCallback(
    (id: PersonaId) => {
      if (id === activePersonaIdRef.current) return
      activePersonaIdRef.current = id
      setActivePersonaIdState(id)
      if (voiceStateRef.current === 'live' && sessionIdRef.current) {
        // Reconnect the same session: transcript kept, new prompt + voice.
        // The backend also moves the stored session to the new persona.
        const sid = sessionIdRef.current
        sessionPersonaRef.current = id
        setVoiceState('connecting')
        void (async () => {
          try {
            await voice.connect(BOT_URL, { persona_id: id, session_id: sid }, handleVoiceEvent)
            appendSystemNote(`Switched to ${personaName(id)} — same session, full context kept.`)
          } catch {
            // The error state was already emitted to handleVoiceEvent.
          }
        })()
      } else if (sessionIdRef.current) {
        // Typed path: the stored session keeps its persona, so the next
        // message starts a fresh one; earlier messages stay on screen.
        sessionIdRef.current = null
        sessionPersonaRef.current = null
        setSessionId(null)
        forgetStoredSession()
        appendSystemNote(`Switched to ${personaName(id)} — earlier messages kept above.`)
      }
    },
    [appendSystemNote, handleVoiceEvent, personaName, voice],
  )

  const resumeSession = useCallback((id: string) => {
    void (async () => {
      try {
        const info = await api.resumeSession(id)
        const detail = await api.getSession(info.session_id)
        sessionIdRef.current = info.session_id
        sessionPersonaRef.current = info.persona_id
        setSessionId(info.session_id)
        activePersonaIdRef.current = info.persona_id
        setActivePersonaIdState(info.persona_id)
        setLiveTurns(detail.turns.map(serverTurn))
        setResumeBanner(
          `Resumed session ${info.session_id} · ${detail.turns.length} earlier turn(s)`,
        )
        setIsLive(detail.turns.length > 0)
        saveStoredSession(info.session_id)
      } catch (err) {
        setApiError(friendlyError(err))
      }
    })()
  }, [])

  // On load: list documents, and pick up the last session when it exists.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const docs = await api.listDocuments()
        if (!cancelled) setRagDocs(docs.documents.map((d) => d.name))
      } catch (err) {
        if (!cancelled) setApiError(friendlyError(err))
      }
      const stored = loadStoredSession()
      if (!stored) return
      try {
        const detail = await api.getSession(stored)
        if (cancelled) return
        sessionIdRef.current = detail.id
        sessionPersonaRef.current = detail.persona_id
        setSessionId(detail.id)
        activePersonaIdRef.current = detail.persona_id
        setActivePersonaIdState(detail.persona_id)
        setLiveTurns(detail.turns.map(serverTurn))
        if (detail.turns.length > 0) {
          setResumeBanner(`Resumed session ${detail.id} · ${detail.turns.length} earlier turn(s)`)
          setIsLive(true)
        }
      } catch {
        // Stale id (fresh database); start clean without an error.
        forgetStoredSession()
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const value = useMemo<AppContextValue>(
    () => ({
      activePersonaId,
      isLive,
      agentStatus,
      voiceState,
      voiceError,
      apiError,
      liveTurns,
      partialLine,
      ragDocs,
      uploading,
      resumeBanner,
      sessionId,
      personas: PERSONAS,
      pastSessions: MOCK_PAST,
      activePersona,
      setActivePersonaId,
      startAgent,
      stopAgent,
      toggleMute,
      sendTypedMessage,
      uploadDoc,
      connectVoice,
      disconnectVoice,
      clearApiError: () => setApiError(null),
      resumeSession,
    }),
    [
      activePersona,
      activePersonaId,
      agentStatus,
      apiError,
      connectVoice,
      disconnectVoice,
      isLive,
      liveTurns,
      partialLine,
      ragDocs,
      resumeBanner,
      resumeSession,
      sendTypedMessage,
      sessionId,
      setActivePersonaId,
      startAgent,
      stopAgent,
      toggleMute,
      uploadDoc,
      uploading,
      voiceError,
      voiceState,
    ],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp outside provider')
  return ctx
}
