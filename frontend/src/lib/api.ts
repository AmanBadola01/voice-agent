// Typed client for the voice-agent HTTP API (backend/api.py).
// Base URLs come from Vite env with local defaults; see .env.example.

import type { PersonaId } from '../mock'

export const API_URL = import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:8000'
export const BOT_URL = import.meta.env.VITE_BOT_URL ?? 'http://127.0.0.1:7860'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function errorMessage(status: number, detail: unknown): string {
  if (typeof detail === 'string' && detail) return detail
  if (status === 0) return 'Backend is unreachable. Start it with scripts\\run_all.bat.'
  return `Request failed (${status})`
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, init)
  } catch {
    throw new ApiError(0, errorMessage(0, null))
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    const detail = (body as { detail?: unknown } | null)?.detail
    throw new ApiError(res.status, errorMessage(res.status, detail))
  }
  return (await res.json()) as T
}

function postJson<T>(path: string, payload: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export type SessionInfo = {
  session_id: string
  resumed: boolean
  persona_id: PersonaId
}

export type ServerTurn = {
  id: number
  speaker: 'user' | 'assistant'
  text: string
  started_at: string
}

export type SessionDetail = {
  id: string
  persona_id: PersonaId
  started_at: string
  ended_at: string | null
  summary: string | null
  turns: ServerTurn[]
}

export type DocumentInfo = { name: string; chunks: number }

export const api = {
  health: () => request<{ status: string; sessions: number }>('/api/health'),
  createSession: (persona_id: PersonaId) =>
    postJson<SessionInfo>('/api/sessions', { persona_id }),
  resumeSession: (resume_session_id: string) =>
    postJson<SessionInfo>('/api/sessions', { resume_session_id }),
  getSession: (id: string) =>
    request<SessionDetail>(`/api/sessions/${encodeURIComponent(id)}`),
  chat: (session_id: string, text: string) =>
    postJson<{ session_id: string; reply: string }>('/api/chat', { session_id, text }),
  listDocuments: () => request<{ documents: DocumentInfo[] }>('/api/documents'),
  uploadDocument: (file: File) => {
    const form = new FormData()
    form.append('file', file, file.name)
    return request<{ name: string; chunks: number; total_chunks: number }>(
      '/api/documents',
      { method: 'POST', body: form },
    )
  },
}
