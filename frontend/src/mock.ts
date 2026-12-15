export type PersonaId = 'support' | 'tech' | 'sales' | 'general'

export type Persona = {
  id: PersonaId
  displayName: string
  description: string
  topics: string
  previewLine: string
  color: string
  voiceLabel: string
}

export const PERSONAS: Persona[] = [
  {
    id: 'support',
    displayName: 'Customer Support',
    description: 'Calm, patient, fix-first help for account and billing issues.',
    topics: 'billing, refunds, account access, plans, receipts',
    previewLine: "Hi, I'm Customer Support. Tell me what went wrong and we'll fix it together.",
    color: '#5b9fd4',
    voiceLabel: 'af_heart',
  },
  {
    id: 'tech',
    displayName: 'Technical Expert',
    description: 'Precise, step-by-step IT and product troubleshooting.',
    topics: 'VPN, setup, errors, integrations, device settings',
    previewLine: "I'm your technical expert. What are you trying to set up or fix?",
    color: '#34d399',
    voiceLabel: 'am_adam',
  },
  {
    id: 'sales',
    displayName: 'Sales Assistant',
    description: 'Warm, helpful guidance on plans, pricing, and demos.',
    topics: 'plans, pricing, features, trials, scheduling a demo',
    previewLine: "I'm Sales. What are you looking for today?",
    color: '#fbbf24',
    voiceLabel: 'af_bella',
  },
  {
    id: 'general',
    displayName: 'General Assistant',
    description: 'Balanced everyday helper for notes, Q&A, and light tasks.',
    topics: 'general questions, summaries, reminders, quick research',
    previewLine: "I'm your general assistant. What can I help you with?",
    color: '#a78bfa',
    voiceLabel: 'am_michael',
  },
]

export type Turn = {
  id: string
  speaker: 'user' | 'assistant'
  text: string
  channel: 'voice' | 'typed'
  personaId?: PersonaId
  at: string
}

export type SessionSummary = {
  topics: string
  decisions: string
  actions: string
}

export type SessionMetrics = {
  turns: number
  duration_s: number
  avg_reply_gap_s: number
  user_turns: number
  assistant_turns: number
}

export type PastSession = {
  id: string
  personaId: PersonaId
  startedAt: string
  endedAt: string
  summary: SessionSummary
  metrics: SessionMetrics
  turns: Turn[]
}

export const MOCK_PAST: PastSession[] = [
  {
    id: '7ec6c78d4de7',
    personaId: 'support',
    startedAt: '2026-12-13T14:22:00Z',
    endedAt: '2026-12-13T14:31:00Z',
    summary: {
      topics: 'Refund delay on last invoice.',
      decisions: 'Escalation ticket opened for billing review.',
      actions: 'User to email receipt; agent to follow up within 24h.',
    },
    metrics: { turns: 14, duration_s: 540, avg_reply_gap_s: 1.8, user_turns: 7, assistant_turns: 7 },
    turns: [
      { id: '1', speaker: 'assistant', text: 'Hi, I\'m Customer Support. How can I help today?', channel: 'voice', personaId: 'support', at: '2026-12-13T14:22:05Z' },
      { id: '2', speaker: 'user', text: 'My refund from last week still hasn\'t arrived.', channel: 'voice', at: '2026-12-13T14:22:18Z' },
      { id: '3', speaker: 'assistant', text: 'I\'m sorry for the delay. Can you confirm the last four digits of the card we refunded?', channel: 'voice', personaId: 'support', at: '2026-12-13T14:22:35Z' },
    ],
  },
  {
    id: '2756e560324c',
    personaId: 'tech',
    startedAt: '2026-12-12T09:10:00Z',
    endedAt: '2026-12-12T09:24:00Z',
    summary: {
      topics: 'VPN disconnects after sleep on Windows.',
      decisions: 'Try split tunneling off and update the VPN client.',
      actions: 'User to reboot and retest; call back if drops persist.',
    },
    metrics: { turns: 22, duration_s: 840, avg_reply_gap_s: 2.1, user_turns: 11, assistant_turns: 11 },
    turns: [
      { id: '1', speaker: 'user', text: 'VPN drops every time my laptop wakes up.', channel: 'typed', at: '2026-12-12T09:10:12Z' },
      { id: '2', speaker: 'assistant', text: 'Let\'s start with the VPN client version—open Settings and tell me the build number.', channel: 'voice', personaId: 'tech', at: '2026-12-12T09:10:40Z' },
    ],
  },
  {
    id: 'a1b2c3d4e5f6',
    personaId: 'sales',
    startedAt: '2026-12-10T16:45:00Z',
    endedAt: '2026-12-10T16:52:00Z',
    summary: {
      topics: 'Team plan pricing and demo scheduling.',
      decisions: 'Pro plan fits five seats; demo offered Thursday.',
      actions: 'Send calendar invite; user shares company size.',
    },
    metrics: { turns: 10, duration_s: 420, avg_reply_gap_s: 1.5, user_turns: 5, assistant_turns: 5 },
    turns: [
      { id: '1', speaker: 'assistant', text: 'I\'m Sales—what are you looking for today?', channel: 'voice', personaId: 'sales', at: '2026-12-10T16:45:08Z' },
      { id: '2', speaker: 'user', text: 'Pricing for a small team, around five people.', channel: 'voice', at: '2026-12-10T16:45:22Z' },
    ],
  },
]

export const MOCK_RAG_DOCS = ['test-policy.txt']