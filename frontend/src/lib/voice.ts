// Voice call client: Pipecat WebRTC transport with RTVI events.
// Framework-free; AppContext subscribes to the event stream.

import { PipecatClient } from '@pipecat-ai/client-js'
import {
  SmallWebRTCTransport,
  type SmallWebRTCTransportConnectionOptions,
} from '@pipecat-ai/small-webrtc-transport'
import type { PersonaId } from '../mock'

export type VoiceConnectionState = 'connecting' | 'ready' | 'disconnected' | 'error'

export type VoiceEvent =
  | { type: 'state'; state: VoiceConnectionState; message?: string }
  | { type: 'userText'; text: string; final: boolean }
  | { type: 'botText'; text: string }
  | { type: 'userSpeaking'; speaking: boolean }
  | { type: 'botSpeaking'; speaking: boolean }

export type VoiceSession = { persona_id: PersonaId; session_id: string }

const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }]

export class VoiceClient {
  private client: PipecatClient | null = null
  private emit: ((event: VoiceEvent) => void) | null = null

  get connected(): boolean {
    return this.client?.connected ?? false
  }

  async connect(
    botUrl: string,
    session: VoiceSession,
    onEvent: (event: VoiceEvent) => void,
  ): Promise<void> {
    await this.disconnect()
    this.emit = onEvent
    const say = (event: VoiceEvent) => this.emit?.(event)

    const transport = new SmallWebRTCTransport({ iceServers: ICE_SERVERS })
    const client = new PipecatClient({ transport, enableMic: true, enableCam: false })
    this.client = client

    client.on('userTranscript', (data) =>
      say({ type: 'userText', text: data.text, final: data.final }),
    )
    client.on('botTranscript', (data) => {
      if (data.text.trim()) say({ type: 'botText', text: data.text })
    })
    client.on('userStartedSpeaking', () => say({ type: 'userSpeaking', speaking: true }))
    client.on('userStoppedSpeaking', () => say({ type: 'userSpeaking', speaking: false }))
    client.on('botStartedSpeaking', () => say({ type: 'botSpeaking', speaking: true }))
    client.on('botStoppedSpeaking', () => say({ type: 'botSpeaking', speaking: false }))
    client.on('botReady', () => say({ type: 'state', state: 'ready' }))
    client.on('disconnected', () => say({ type: 'state', state: 'disconnected' }))
    client.on('deviceError', () =>
      say({
        type: 'state',
        state: 'error',
        message: 'Microphone is blocked. Allow mic access, or keep chatting by typing.',
      }),
    )
    client.on('transportStateChanged', (state) => {
      if (state === 'error') {
        say({
          type: 'state',
          state: 'error',
          message: 'Voice connection failed. The bot may be down; typed chat still works.',
        })
      }
    })

    say({ type: 'state', state: 'connecting' })
    const params: SmallWebRTCTransportConnectionOptions = {
      webrtcRequestParams: {
        endpoint: `${botUrl}/api/offer`,
        requestData: {
          persona_id: session.persona_id,
          session_id: session.session_id,
        },
      },
    }
    try {
      await client.connect(params)
    } catch (err) {
      say({
        type: 'state',
        state: 'error',
        message: err instanceof Error && err.message ? err.message : 'Could not reach the voice bot.',
      })
      await this.disconnect()
      throw err
    }
  }

  setMicEnabled(on: boolean): void {
    try {
      this.client?.enableMic(on)
    } catch {
      // Not connected; nothing to mute.
    }
  }

  async disconnect(): Promise<void> {
    const client = this.client
    this.client = null
    this.emit = null
    if (client) {
      try {
        await client.disconnect()
      } catch {
        // Already gone.
      }
    }
  }
}
