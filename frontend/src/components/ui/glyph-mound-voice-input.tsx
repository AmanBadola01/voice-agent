import {
  Fragment,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import { MessageSquare, Paperclip } from "lucide-react"

export type GlyphMoundVariant = "glyph" | "dots"
export type GlyphMoundInputMode = "voice" | "chat"
export type GlyphMoundAssistantOption = { value: string; label: string }

export interface GlyphMoundVoiceInputProps {
  /** "glyph": the mound is drawn in shimmering monospace characters. "dots": a dot matrix whose dot size follows the level. */
  variant?: GlyphMoundVariant
  /** The words the input "hears". They fly out of the mound and land in order. Split on ordinary spaces only, so a no-break space keeps two words together. */
  phrase?: string
  /** Shown while the field is empty. */
  placeholder?: string
  /** Shown from the tap until the first word lands. */
  listeningLabel?: string
  /** Loop the whole take (tap, dictate, think, clear) without interaction. */
  autoPlay?: boolean
  /** Height of the stage the card is centred in. */
  height?: string | number
  className?: string
  /** Called once a take finishes, with the full transcript. */
  onTranscript?: (text: string) => void
  /** When set, the mic button calls this instead of playing the dictation take. */
  onMicPress?: () => void
  /** While true, the mound loops its live pulse for a real call. */
  liveMound?: boolean
  inputMode?: GlyphMoundInputMode
  onInputModeChange?: (mode: GlyphMoundInputMode) => void
  onAttachClick?: () => void
  chatDraft?: string
  onChatDraftChange?: (value: string) => void
  onChatSubmit?: () => void
  chatPlaceholder?: string
  /** Assistant / persona picker rendered inside the card (top row). */
  assistantOptions?: GlyphMoundAssistantOption[]
  assistantValue?: string
  onAssistantChange?: (value: string) => void
  assistantAriaLabel?: string
  /** Filenames shown as chips inside the card (user attachments). */
  attachedDocs?: string[]
}

export type GlyphMoundVoiceInputHandle = {
  startTake: () => void
  stopTake: () => void
}

type Phase = "idle" | "listening" | "thinking" | "done" | "clearing"

// #region timeline
// All times are seconds on the component's own clock (it pauses off-screen).
// Measured frame by frame on the 60 fps reference: tap at 0.55 s, first words
// leave the mound 1.4 s after the tap, a word every 0.3 s, "thinking" 0.3 s
// after the last word leaves, the mic back 2.3 s later, the text held 3.1 s,
// a 0.02 s left-to-right stagger on the blur-out, and the placeholder 0.45 s
// after the last word is gone.
export const T = {
  firstWord: 1.4,
  perWord: 0.3,
  flight: 0.62,
  resolve: 0.5,
  thinkAfter: 0.3,
  think: 2.3,
  hold: 3.1,
  clearStagger: 0.02,
  clearDur: 0.4,
  emptyGap: 0.45,
  restBeforeTap: 1.0,
}

const CARD_MIN_H = 84
const CARD_MAX_H = 272
const LINE_PX = 19.5
const TEXT_BOTTOM_INSET = 46
const TOOLBAR_BOTTOM = 12
const MIC_BOTTOM = 10
const COMPACT_MAX_W = 560
const GROW_MAX_W = 500

function estimateWrappedLines(text: string, charsPerLine = 50) {
  const t = text.trim()
  if (!t) return 0
  return t.split(/\n/).reduce((n, line) => n + Math.max(1, Math.ceil(line.length / charsPerLine)), 0)
}

export interface Timeline {
  preClear: boolean
  tap: number
  spawns: number[]
  /** When the mound starts to sink: it settles while the last words are still in flight. */
  fall: number
  think: number
  done: number
  clear: number
  placeholder: number
  next: number
}

export function clearSpan(words: number) {
  return (words - 1) * T.clearStagger + T.clearDur
}

export function makeTimeline(words: number, tap: number, preClear: boolean, loop: boolean): Timeline {
  const spawns = Array.from({ length: words }, (_, i) => tap + T.firstWord + i * T.perWord)
  const last = spawns[spawns.length - 1] ?? tap + T.firstWord
  const think = last + T.thinkAfter
  const done = think + T.think
  const clear = loop ? done + T.hold : Infinity
  const placeholder = clear + clearSpan(words) + T.emptyGap
  return { preClear, tap, spawns, fall: think - 0.9, think, done, clear, placeholder, next: placeholder + T.restBeforeTap }
}

export function phaseAt(tl: Timeline, t: number): Phase {
  if (t < tl.tap) return tl.preClear ? "clearing" : "idle"
  if (t < tl.think) return "listening"
  if (t < tl.done) return "thinking"
  if (t < tl.clear) return "done"
  if (t < tl.placeholder) return "clearing"
  return "idle"
}

/** Squeeze the words still to come into a quick burst (the user pressed stop). */
export function stopEarly(tl: Timeline, t: number, loop: boolean): Timeline {
  if (t < tl.tap || t >= tl.think) return tl
  const spawns = tl.spawns.map((s, i) => {
    if (s <= t) return s
    const k = tl.spawns.slice(0, i).filter((x) => x > t).length
    return t + 0.05 + k * 0.07
  })
  const last = spawns[spawns.length - 1]
  const think = Math.max(t + 0.05, last + 0.15)
  const done = think + T.think
  const clear = loop ? done + T.hold : Infinity
  const placeholder = clear + clearSpan(spawns.length) + T.emptyGap
  return { ...tl, spawns, fall: Math.min(tl.fall, t), think, done, clear, placeholder, next: placeholder + T.restBeforeTap }
}
// #endregion

// Cheap stable hash noise in [0, 1) for per-cell flicker.
const hn = (a: number, b: number, c: number) => {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453
  return s - Math.floor(s)
}
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth = (v: number) => {
  const x = clamp01(v)
  return x * x * (3 - 2 * x)
}

// Character tiers by level, densest last. Matches the reference's mix: sparse
// punctuation around the edge, letters on the flanks, heavy glyphs in the core.
const TIER_FAINT = ".,:;~-=+'"
const TIER_LOW = "()/|1?ijltfrxvnuczj"
const TIER_MID = "JUYXCLQ0Zmwqpdbkhao"
const TIER_HIGH = "*#%&8$BMW@"

function pickChar(v: number) {
  const tier = v < 0.12 ? TIER_FAINT : v < 0.38 ? TIER_LOW : v < 0.62 ? TIER_MID : TIER_HIGH
  return tier[(Math.random() * tier.length) | 0]
}

interface Particle {
  word: number
  born: number
  dur: number
  x0: number
  y0: number
  cx: number
  cy: number
  x1: number
  y1: number
  size: number
}

const GlyphMoundVoiceInput = forwardRef<GlyphMoundVoiceInputHandle, GlyphMoundVoiceInputProps>(function GlyphMoundVoiceInput(
  {
    variant = "glyph",
    phrase = "Remind me to send Client\u00a01 the case study, then book a quiet call with Client\u00a02 on Friday.",
    placeholder = "Tap the key and speak",
    listeningLabel = "Listening…",
    autoPlay = true,
    height = "auto",
    className = "",
    onTranscript,
    onMicPress,
    liveMound = false,
    inputMode = "voice",
    onInputModeChange,
    onAttachClick,
    chatDraft = "",
    onChatDraftChange,
    onChatSubmit,
    chatPlaceholder = "Message the agent…",
    assistantOptions,
    assistantValue,
    onAssistantChange,
    assistantAriaLabel = "Assistant",
    attachedDocs,
  },
  ref,
) {
  const words = useMemo(() => phrase.trim().split(/[ \t\r\n]+/).filter(Boolean), [phrase])
  const showAssistant = Boolean(assistantOptions?.length)
  const attachedList = attachedDocs?.filter(Boolean) ?? []
  const hasAttachedDocs = attachedList.length > 0
  const attachedRows = hasAttachedDocs ? Math.ceil(attachedList.length / 3) : 0
  const textTop = 15 + (hasAttachedDocs ? 10 + attachedRows * 22 : 0)
  const layoutChromeY = textTop + TEXT_BOTTOM_INSET
  const cardMinH = hasAttachedDocs ? CARD_MIN_H + 10 + attachedRows * 22 : CARD_MIN_H

  const cardRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wordRefs = useRef<(HTMLSpanElement | null)[]>([])
  const idlePhRef = useRef<HTMLSpanElement>(null)
  const listenPhRef = useRef<HTMLSpanElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const chatInputRef = useRef<HTMLTextAreaElement>(null)
  const voiceTextRef = useRef<HTMLParagraphElement>(null)

  const [phase, setPhase] = useState<Phase>("idle")
  const [seconds, setSeconds] = useState(0)
  const [voiceLandCount, setVoiceLandCount] = useState(0)
  const [measuredTextH, setMeasuredTextH] = useState(LINE_PX)
  const landRef = useRef(0)

  // Mutable engine state lives in one ref so the rAF loop never re-renders.
  const eng = useRef({
    clock: 0,
    tl: null as Timeline | null,
    t0: 0,
    spawned: 0,
    particles: [] as Particle[],
    chars: [] as string[],
    color: "255,255,255",
    dark: true,
    phase: "idle" as Phase,
    seconds: -1,
    reported: false,
    reduced: false,
  })

  const propsRef = useRef({ autoPlay, onTranscript, words, variant, inputMode, liveMound })
  propsRef.current = { autoPlay, onTranscript, words, variant, inputMode, liveMound }

  const begin = useCallback((preClear: boolean, tap: number) => {
    const e = eng.current
    e.t0 = e.clock
    e.tl = makeTimeline(propsRef.current.words.length, tap, preClear, propsRef.current.autoPlay)
    e.spawned = 0
    e.particles = []
    e.reported = false
  }, [])

  // Fresh take whenever the copy or the loop setting changes.
  useEffect(() => {
    if (autoPlay || liveMound) begin(false, 0.55)
    else eng.current.tl = null
  }, [autoPlay, liveMound, words, begin])

  const startVoiceTake = useCallback(() => {
    const e = eng.current
    const t = e.clock - e.t0
    const p = e.tl ? phaseAt(e.tl, t) : "idle"
    if (p === "listening" && e.tl) {
      e.tl = stopEarly(e.tl, t, propsRef.current.autoPlay)
      return
    }
    if (p === "thinking") return
    const hasText = p === "done" || p === "clearing"
    begin(hasText, hasText ? clearSpan(propsRef.current.words.length) + 0.25 : 0.12)
  }, [begin])

  const onPress = () => {
    if (inputMode === "chat") {
      onInputModeChange?.("voice")
      if (onMicPress) {
        onMicPress()
        return
      }
      window.requestAnimationFrame(() => startVoiceTake())
      return
    }
    if (onMicPress) {
      onMicPress()
      return
    }
    startVoiceTake()
  }

  useEffect(() => {
    if (inputMode === "chat") chatInputRef.current?.focus()
  }, [inputMode])

  useImperativeHandle(
    ref,
    () => ({
      startTake() {
        const e = eng.current
        const t = e.clock - e.t0
        const p = e.tl ? phaseAt(e.tl, t) : "idle"
        if (p === "listening" || p === "thinking") return
        const hasText = p === "done" || p === "clearing"
        begin(hasText, hasText ? clearSpan(propsRef.current.words.length) + 0.25 : 0.12)
      },
      stopTake() {
        const e = eng.current
        const t = e.clock - e.t0
        const p = e.tl ? phaseAt(e.tl, t) : "idle"
        if (p === "listening" && e.tl) {
          e.tl = stopEarly(e.tl, t, propsRef.current.autoPlay)
        }
      },
    }),
    [begin],
  )

  useEffect(() => {
    const card = cardRef.current
    const canvas = canvasRef.current
    if (!card || !canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    const e = eng.current
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    e.reduced = mq.matches
    const onMq = () => (e.reduced = mq.matches)
    mq.addEventListener?.("change", onMq)

    let w = 0
    let h = 0
    let dpr = 1
    const resize = () => {
      const r = card.getBoundingClientRect()
      dpr = Math.min(window.devicePixelRatio || 1, 2.5)
      w = r.width
      h = r.height
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      canvas.style.width = w + "px"
      canvas.style.height = h + "px"
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(card)

    // The piece is always black, so the grains are always white and glow
    // additively. Never inherit the host page's text colour here: on a light
    // page that is near-black and the grains vanish into the card.
    const readColor = () => {
      e.color = "244,244,244"
      e.dark = true
    }
    readColor()

    let visible = true
    const io = new IntersectionObserver(([en]) => (visible = en.isIntersecting))
    io.observe(card)

    let raf = 0
    let last = performance.now()
    let frame = 0

    const moundCentre = (t: number) => w * (0.52 + 0.035 * Math.sin(t * 0.9) + 0.02 * Math.sin(t * 2.3 + 1))

    // Height of the mound in px at x, before the envelope.
    const shape = (x: number, t: number, still: boolean) => {
      // A sand-pile: straight-ish flanks (the reference reads as a triangle)
      // softened by a gaussian, plus a smaller hump that wanders over it.
      const c = still ? w * 0.52 : moundCentre(t)
      const dx = Math.abs(x - c) / (w * 0.33)
      const tri = dx < 1 ? (1 - dx) ** 1.15 : 0
      const gau = Math.exp(-(((x - c) / (w * 0.15)) ** 2))
      const so = still ? w * 0.08 : w * 0.1 * Math.sin(t * 1.3 + 1)
      const sec = 0.3 * Math.exp(-(((x - c - so) / (w * 0.06)) ** 2))
      // Speech-like loudness: a syllable beat riding a slower phrase swell,
      // with a third bump that pops up on either flank now and then.
      const so2 = still ? -w * 0.12 : -w * 0.14 * Math.sin(t * 0.7 + 2)
      const third = still ? 0 : 0.22 * Math.max(0, Math.sin(t * 1.9)) * Math.exp(-(((x - c - so2) / (w * 0.05)) ** 2))
      const loud = still
        ? 1
        : 0.7 + 0.22 * (0.5 + 0.5 * Math.sin(t * 8.3)) * (0.5 + 0.5 * Math.sin(t * 2.9 + 1)) + 0.08 * Math.sin(t * 11.3 + x * 0.035)
      return ((0.6 * tri + 0.4 * gau + sec + third) / 1.05) * loud
    }

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      if (!visible || document.hidden) return
      e.clock += dt
      frame++
      if (frame % 30 === 1) readColor()

      const { autoPlay, words: ws, variant: v, onTranscript: report, liveMound: livePulse } = propsRef.current
      const loop = autoPlay || livePulse
      let tl = e.tl
      let t = e.clock - e.t0
      if (tl && loop && t >= (livePulse ? tl.done + 0.15 : tl.next)) {
        begin(false, 0)
        tl = e.tl
        t = 0
      }

      const ph: Phase = tl ? phaseAt(tl, t) : "idle"
      if (ph !== e.phase) {
        e.phase = ph
        setPhase(ph)
        if (ph === "done" && !e.reported) {
          e.reported = true
          report?.(ws.join(" "))
        }
      }
      const secs = tl && ph === "listening" ? Math.floor(Math.max(0, t - tl.tap)) : 0
      if (secs !== e.seconds) {
        e.seconds = secs
        setSeconds(secs)
      }

      let landed = 0
      if (tl && t >= tl.tap && t < tl.placeholder) {
        for (let i = 0; i < ws.length; i++) {
          if (t < tl.clear) {
            const land = tl.spawns[i] + (e.reduced ? 0 : T.flight)
            if (t >= land - 0.05) landed = i + 1
          } else {
            const c = clamp01((t - tl.clear - i * T.clearStagger) / T.clearDur)
            if (c < 0.92) landed = i + 1
          }
        }
      }
      if (landed !== landRef.current) {
        landRef.current = landed
        setVoiceLandCount(landed)
      }

      const reduced = e.reduced

      // ---- DOM: placeholders, words, button press ----------------------
      const idleOp = !tl
        ? 1
        : t < tl.tap
          ? tl.preClear ? 0 : 1 - smooth((t - (tl.tap - 0.12)) / 0.12)
          : smooth((t - tl.placeholder) / 0.4)
      const firstSpawn = tl ? tl.spawns[0] ?? tl.think : 0
      const listenOp = tl && t >= tl.tap && t < tl.think + 0.3
        ? smooth((t - tl.tap - 0.12) / 0.15) * (1 - smooth((t - firstSpawn - 0.05) / 0.3))
        : 0
      if (idlePhRef.current) idlePhRef.current.style.opacity = String(idleOp)
      if (listenPhRef.current) listenPhRef.current.style.opacity = String(listenOp)

      for (let i = 0; i < ws.length; i++) {
        const el = wordRefs.current[i]
        if (!el) continue
        let op = 0
        let blur = 0
        let lift = 0
        if (tl) {
          if (t < tl.tap) {
            if (tl.preClear) {
              const c = clamp01((t - i * T.clearStagger) / T.clearDur)
              op = 1 - c
              blur = 6 * c
            }
          } else if (t >= tl.clear) {
            const c = clamp01((t - tl.clear - i * T.clearStagger) / T.clearDur)
            op = 1 - smooth(c)
            blur = 6 * c
            lift = -3 * smooth(c)
          } else {
            const land = tl.spawns[i] + (reduced ? 0 : T.flight)
            const p = clamp01((t - land + 0.1) / T.resolve)
            op = reduced ? smooth(p * 2) : p <= 0 ? 0 : 0.3 + 0.7 * smooth(p)
            blur = reduced ? 0 : 7 * (1 - smooth(p))
          }
        }
        el.style.opacity = op.toFixed(3)
        el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "none"
        el.style.transform = lift < -0.05 ? `translateY(${lift.toFixed(2)}px)` : ""
      }

      if (buttonRef.current && tl && !reduced) {
        const k = Math.exp(-(((t - tl.tap) / 0.07) ** 2))
        buttonRef.current.style.transform = k > 0.01 ? `scale(${(1 - 0.08 * k).toFixed(3)})` : ""
      }

      // ---- Canvas -----------------------------------------------------
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      if (!tl || w === 0 || propsRef.current.inputMode === "chat") return

      let env = 0
      // Rise over 1 s after the tap, sink to a low shimmer (24%) from `fall`,
      // then fade out when the mic comes back.
      if (t >= tl.tap && t < tl.done)
        env = smooth((t - tl.tap - 0.05) / 1.0) * (1 - 0.76 * smooth((t - tl.fall) / 1.1))
      else if (t >= tl.done) env = 0.24 * (1 - smooth((t - tl.done) / 0.6))

      const col = e.color
      const still = reduced
      const base = h - 6

      if (env > 0.005) {
        if (v === "glyph") {
          const cw = 5.0
          const rh = 7.6
          const cols = Math.floor((w - 8) / cw)
          const x0 = (w - cols * cw) / 2
          const rows = 12
          if (e.chars.length !== cols * rows) e.chars = new Array(cols * rows).fill("")
          ctx.font = `500 7.8px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`
          ctx.textAlign = "center"
          ctx.textBaseline = "middle"
          const c = still ? w * 0.52 : moundCentre(t)
          for (let ci = 0; ci < cols; ci++) {
            const x = x0 + (ci + 0.5) * cw
            const hp = env * 62 * shape(x, t, still)
            const floor = env * Math.exp(-(((x - c) / (w * 0.33)) ** 8))
            for (let r = 0; r < rows; r++) {
              const yc = r * rh + rh / 2
              const d = hp - yc
              // Level is relative to the envelope, so the low shimmer while
              // thinking stays bright instead of fading to dust.
              let lv = d > 0 ? clamp01(d / (30 * Math.max(0.45, env)) + 0.3) : -1
              if (r === 0 && floor > 0.2) lv = Math.max(lv, 0.18 + 0.3 * floor)
              let alpha: number
              if (lv < 0) {
                // A few loose characters float just above the surface.
                if (d < -14 || still || Math.abs(x - c) > w * 0.34) continue
                const idx = ci * rows + r
                const seed = Math.sin(idx * 12.9898 + Math.floor(t * 9) * 78.233) * 43758.5453
                if (seed - Math.floor(seed) > 0.1 * env) continue
                lv = 0.05
                alpha = 0.32 * env
              } else {
                // Flicker: each cell re-rolls its weight about 12 times a second,
                // so the pile reads as loose grains, not a solid shape.
                const n = still ? 0.7 : hn(ci, r, Math.floor(t * 12))
                if (r > 0 && n < 0.1 * (1 - lv)) continue
                lv = clamp01(lv * (0.75 + 0.4 * n))
                alpha = (0.22 + 0.78 * lv) * Math.min(1, env * 3)
              }
              const idx = ci * rows + r
              if (!e.chars[idx] || (!still && Math.random() < 0.32)) e.chars[idx] = pickChar(lv)
              ctx.fillStyle = `rgba(${col},${alpha.toFixed(3)})`
              ctx.fillText(e.chars[idx], x, base - yc + 2)
            }
          }
        } else {
          const pitch = 4.8
          const cols = Math.floor((w - 8) / pitch)
          const x0 = (w - cols * pitch) / 2
          const rows = 18
          const c = still ? w * 0.52 : moundCentre(t)
          for (let ci = 0; ci < cols; ci++) {
            const x = x0 + (ci + 0.5) * pitch
            const hp = env * 62 * shape(x, t, still)
            const floor = env * Math.exp(-(((x - c) / (w * 0.33)) ** 8))
            for (let r = 0; r < rows; r++) {
              const yc = r * pitch + pitch / 2
              const d = hp - yc
              let lv = d > 0 ? clamp01(d / (30 * Math.max(0.45, env)) + 0.12) : -1
              if (r === 0 && floor > 0.2) lv = Math.max(lv, 0.1 + 0.35 * floor * (0.6 + 0.4 * Math.sin(ci * 1.7 + t * 6)))
              let rad: number
              let alpha: number
              if (lv < 0) {
                if (d < -10 || still || Math.abs(x - c) > w * 0.34) continue
                const seed = Math.sin((ci * rows + r) * 12.9898 + Math.floor(t * 9) * 78.233) * 43758.5453
                if (seed - Math.floor(seed) > 0.12 * env) continue
                rad = 0.5
                alpha = 0.35 * env
              } else {
                const n = still ? 0.7 : hn(ci, r, Math.floor(t * 12))
                if (r > 0 && n < 0.34 * (1 - lv)) continue
                const q = clamp01(lv * (0.3 + 0.95 * n))
                rad = 0.45 + 1.75 * q ** 1.25
                alpha = (0.3 + 0.7 * q) * Math.min(1, env * 3)
              }
              ctx.fillStyle = `rgba(${col},${alpha.toFixed(3)})`
              ctx.beginPath()
              ctx.arc(x, base - yc + 2, rad, 0, Math.PI * 2)
              ctx.fill()
            }
          }
        }
      }

      // ---- Particles: peel off the mound and stream to the word ---------
      if (!reduced) {
        while (e.spawned < ws.length && t >= tl.spawns[e.spawned]) {
          const i = e.spawned++
          const el = wordRefs.current[i]
          if (!el) continue
          const cr = card.getBoundingClientRect()
          const r = el.getBoundingClientRect()
          const tx = r.left - cr.left
          const ty = r.top - cr.top + r.height / 2
          const n = Math.min(30, 14 + Math.round(ws[i].length * 2))
          const c = moundCentre(t)
          for (let k = 0; k < n; k++) {
            const sx = c + (Math.random() - 0.5) * w * 0.13
            const sy = base - env * 62 * shape(sx, t, false) + 4
            const x1 = tx + Math.random() * r.width
            const y1 = ty + (Math.random() - 0.5) * r.height * 0.7
            e.particles.push({
              word: i,
              born: tl.spawns[i] + Math.random() * 0.3,
              dur: 0.42 + Math.random() * 0.22,
              x0: sx,
              y0: sy,
              cx: (sx + x1) / 2 + (Math.random() - 0.3) * 50,
              cy: Math.min(sy, y1) - 6 - Math.random() * 26,
              x1,
              y1,
              size: v === "glyph" ? 1.5 + Math.random() * 1.1 : 0.9 + Math.random() * 0.8,
            })
          }
        }

        const at = (p: Particle, u: number) => {
          const q = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2
          const a = 1 - q
          return [a * a * p.x0 + 2 * a * q * p.cx + q * q * p.x1, a * a * p.y0 + 2 * a * q * p.cy + q * q * p.y1]
        }
        const keep: Particle[] = []
        for (const p of e.particles) {
          const age = t - p.born
          if (age < 0) {
            keep.push(p)
            continue
          }
          const u = age / p.dur
          if (u > 1.45) continue
          keep.push(p)
          // After landing, linger as a fading speck cloud over the word.
          const fade = u <= 1 ? 1 : 1 - (u - 1) / 0.45
          const [x, y] = at(p, Math.min(1, u))
          const jx = u > 1 ? (Math.random() - 0.5) * 1.6 : 0
          const jy = u > 1 ? (Math.random() - 0.5) * 1.6 : 0
          // Streak: sample the curve a little behind the head.
          if (u > 0.04 && u < 1) {
            const [bx, by] = at(p, Math.max(0, u - 0.07))
            const g = ctx.createLinearGradient(bx, by, x, y)
            g.addColorStop(0, `rgba(${col},0)`)
            g.addColorStop(1, `rgba(${col},${(0.4 * fade).toFixed(3)})`)
            ctx.strokeStyle = g
            ctx.lineWidth = p.size * 0.7
            ctx.beginPath()
            ctx.moveTo(bx, by)
            ctx.lineTo(x, y)
            ctx.stroke()
          }
          ctx.fillStyle = `rgba(${col},${(0.95 * fade).toFixed(3)})`
          if (v === "glyph") ctx.fillRect(x + jx - p.size / 2, y + jy - p.size / 2, p.size, p.size)
          else {
            ctx.beginPath()
            ctx.arc(x + jx, y + jy, p.size, 0, Math.PI * 2)
            ctx.fill()
          }
        }
        e.particles = keep
      }

      // ---- Glow: one blurred copy of the frame on top --------------------
      if ("filter" in ctx) {
        ctx.save()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.globalCompositeOperation = e.dark ? "lighter" : "source-over"
        ctx.globalAlpha = e.dark ? 0.7 : 0.22
        ctx.filter = `blur(${(3 * dpr).toFixed(1)}px)`
        ctx.drawImage(canvas, 0, 0)
        ctx.restore()
      }
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      mq.removeEventListener?.("change", onMq)
    }
  }, [begin])

  const voiceSizingText = useMemo(() => {
    if (voiceLandCount <= 0) return ""
    return words.slice(0, voiceLandCount).join(" ")
  }, [voiceLandCount, words])

  const contentLineCount = useMemo(() => {
    if (inputMode === "chat") return estimateWrappedLines(chatDraft)
    return estimateWrappedLines(voiceSizingText)
  }, [inputMode, chatDraft, voiceSizingText])

  const hasContent = contentLineCount > 0

  useLayoutEffect(() => {
    const el = inputMode === "chat" ? chatInputRef.current : voiceTextRef.current
    if (!el) {
      setMeasuredTextH(hasContent ? LINE_PX : LINE_PX)
      return
    }
    if (inputMode === "chat") {
      el.style.height = "0px"
      const next = Math.min(el.scrollHeight, LINE_PX * 10)
      el.style.height = ""
      setMeasuredTextH(Math.max(LINE_PX, next))
    } else {
      setMeasuredTextH(Math.max(LINE_PX, Math.min(el.scrollHeight, LINE_PX * 10)))
    }
  }, [inputMode, chatDraft, voiceSizingText, hasContent, voiceLandCount, phrase])

  const cardHeight = useMemo(() => {
    const linesFromMeasure = Math.ceil(measuredTextH / LINE_PX)
    const lines = hasContent ? Math.max(contentLineCount, linesFromMeasure, 1) : 1
    const bodyH = Math.min(LINE_PX * lines, LINE_PX * 10)
    return Math.round(Math.min(CARD_MAX_H, Math.max(cardMinH, layoutChromeY + bodyH)))
  }, [contentLineCount, hasContent, measuredTextH, cardMinH, layoutChromeY])

  const cardMaxWidth = hasContent ? GROW_MAX_W : COMPACT_MAX_W
  const isCompact = !hasContent && phase === "idle"

  const live = phase === "listening" || phase === "thinking"
  // Keep the last label while the pill fades out, so "thinking" doesn't flip
  // back to a timer on its way out.
  const statusRef = useRef("0:00")
  if (phase === "thinking") statusRef.current = "thinking"
  else if (phase === "listening") statusRef.current = `0:${String(Math.min(59, seconds)).padStart(2, "0")}`
  const status = statusRef.current
  const label = phase === "listening" ? "Stop dictation" : phase === "thinking" ? "Transcribing" : "Start dictation"

  // Outgoing icon fades first, incoming waits for it: no overlap mid-swap.
  const icon = (on: boolean) =>
    `absolute inset-0 grid place-items-center transition-[opacity,transform] motion-reduce:transition-none ${
      on ? "opacity-100 scale-100 duration-200 delay-[120ms]" : "opacity-0 scale-75 duration-[140ms] delay-0"
    }`

  return (
    <div
      className={`relative flex w-full items-center justify-center bg-background px-4 ${className}`}
      style={
        {
          width: "100%",
          height: height === "auto" || height === undefined ? "auto" : height,
          minHeight: isCompact ? cardHeight + 4 : typeof height === "number" ? height : 0,
          // Always black, whatever the host theme: the tokens are re-pointed for
          // this subtree only, so every bg-/text- class and the canvas follow.
          "--color-background": "#0b0b0b",
          "--color-foreground": "#f4f4f4",
          "--color-muted-foreground": "#8a8a8a",
          colorScheme: "dark",
        } as CSSProperties
      }
    >
      <div
        ref={cardRef}
        className="relative w-full overflow-hidden gmv-card"
        style={{
          maxWidth: cardMaxWidth,
          height: cardHeight,
          color: "var(--color-foreground)",
          borderRadius: isCompact ? 24 : 22,
          background: "color-mix(in oklab, var(--color-foreground) 7%, var(--color-background))",
          boxShadow:
            "inset 0 1px 0 color-mix(in oklab, var(--color-foreground) 6%, transparent), 0 0 0 1px color-mix(in oklab, var(--color-foreground) 5%, transparent), 0 24px 48px -16px color-mix(in oklab, black 45%, transparent)",
        }}
      >
        {hasAttachedDocs ? (
          <div
            className="gmv-attached-docs absolute flex flex-wrap items-center gap-1.5"
            style={{ left: 14, top: 11, right: 92 }}
            aria-label="Attached documents"
          >
            {attachedList.map((name) => (
              <span key={name} className="gmv-doc-chip" title={name}>
                {name}
              </span>
            ))}
          </div>
        ) : null}

        {inputMode === "chat" ? (
          <textarea
            ref={chatInputRef}
            value={chatDraft}
            onChange={(e) => onChatDraftChange?.(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                onChatSubmit?.()
              }
            }}
            placeholder={chatPlaceholder}
            aria-label={chatPlaceholder}
            className="gmv-chat-input absolute resize-none border-0 bg-transparent outline-none"
            style={{
              left: 18,
              top: textTop,
              right: 92,
              bottom: TEXT_BOTTOM_INSET,
              fontSize: 14,
              lineHeight: `${LINE_PX}px`,
              maxHeight: cardHeight - layoutChromeY,
              color: "color-mix(in oklab, var(--color-foreground) 92%, transparent)",
            }}
          />
        ) : (
          <div
            className="absolute select-none"
            style={{
              left: 18,
              top: textTop,
              right: 92,
              fontSize: 14,
              lineHeight: `${LINE_PX}px`,
              maxHeight: cardHeight - layoutChromeY,
              overflow: "hidden",
            }}
            aria-live="polite"
          >
            <span
              ref={idlePhRef}
              aria-hidden={phase !== "idle"}
              className="pointer-events-none absolute left-0 top-0 whitespace-nowrap text-muted-foreground"
              style={{ opacity: 1 }}
            >
              {placeholder}
            </span>
            <span
              ref={listenPhRef}
              aria-hidden
              className="pointer-events-none absolute left-0 top-0 whitespace-nowrap text-muted-foreground"
              style={{ opacity: 0 }}
            >
              {listeningLabel}
            </span>
            <p
              ref={voiceTextRef}
              className="relative m-0"
              style={{ color: "color-mix(in oklab, var(--color-foreground) 92%, transparent)" }}
            >
              {words.map((wd, i) => (
                <Fragment key={i}>
                  <span
                    ref={(el) => {
                      wordRefs.current[i] = el
                    }}
                    className="inline-block"
                    style={{ opacity: 0 }}
                  >
                    {wd}
                  </span>
                  {i < words.length - 1 ? " " : null}
                </Fragment>
              ))}
            </p>
          </div>
        )}

        <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute left-0 top-0" />

        <div
          className={`absolute flex items-center gap-[5px] text-muted-foreground transition-opacity duration-300 motion-reduce:transition-none ${
            live ? "opacity-100" : "opacity-0"
          }`}
          style={{ right: 19, top: 15, height: 19.5, fontSize: 11, fontVariantNumeric: "tabular-nums" }}
          aria-hidden={!live}
        >
          <span
            className={`block rounded-full ${status === "thinking" ? "gmv-pulse motion-reduce:animate-none" : ""}`}
            style={{ background: "var(--color-foreground)", width: 5, height: 5 }}
          />
          <span>{status}</span>
        </div>

        <div className="absolute flex items-center gap-[6px]" style={{ left: 14, bottom: TOOLBAR_BOTTOM }}>
          <button
            type="button"
            aria-label="Type a message"
            aria-pressed={inputMode === "chat"}
            onClick={() => onInputModeChange?.("chat")}
            className={`gmv-side-btn ${inputMode === "chat" ? "gmv-side-btn-active" : ""}`}
          >
            <MessageSquare size={15} strokeWidth={2} aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Attach document"
            onClick={() => onAttachClick?.()}
            className="gmv-side-btn"
          >
            <Paperclip size={15} strokeWidth={2} aria-hidden />
          </button>
          {showAssistant ? (
            <select
              className="gmv-assistant-select gmv-assistant-select--toolbar"
              value={assistantValue ?? assistantOptions![0]?.value ?? ""}
              onChange={(e) => onAssistantChange?.(e.target.value)}
              aria-label={assistantAriaLabel}
            >
              {assistantOptions!.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        <button
          ref={buttonRef}
          type="button"
          onClick={onPress}
          aria-label={label}
          className="absolute grid place-items-center rounded-full outline-none transition-[background-color] duration-200 focus-visible:ring-2 focus-visible:ring-foreground/40 active:scale-95 motion-reduce:transition-none"
          style={{
            right: 14,
            bottom: MIC_BOTTOM,
            width: 41,
            height: 41,
            background: "color-mix(in oklab, var(--color-foreground) 14%, var(--color-background))",
            color: "var(--color-foreground)",
          }}
        >
          <span className={icon(!live)}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="9" y="2.5" width="6" height="12" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0" />
              <path d="M12 18v3.5" />
            </svg>
          </span>
          <span className={icon(phase === "listening")}>
            <span className="block" style={{ background: "var(--color-foreground)", width: 11, height: 11, borderRadius: 2.5 }} />
          </span>
          <span className={icon(phase === "thinking")}>
            <span className="flex gap-[3px]">
              {[0, 1, 2].map((d) => (
                <span key={d} className="block rounded-full" style={{ background: "var(--color-foreground)", width: 3.5, height: 3.5 }} />
              ))}
            </span>
          </span>
        </button>

        <style>{`
          @keyframes gmv-pulse { 0%, 100% { opacity: 1 } 50% { opacity: 0.3 } }
          .gmv-pulse { animation: gmv-pulse 1.1s ease-in-out infinite; }
          @media (prefers-reduced-motion: reduce) { .gmv-pulse { animation: none; } }
          .gmv-side-btn {
            width: 30px;
            height: 30px;
            border-radius: 999px;
            display: grid;
            place-items: center;
            color: var(--color-foreground);
            background: color-mix(in oklab, var(--color-foreground) 10%, var(--color-background));
            border: none;
            cursor: pointer;
            opacity: 0.72;
            transition: opacity 0.15s, background-color 0.15s;
          }
          .gmv-side-btn:hover { opacity: 1; }
          .gmv-side-btn-active { opacity: 1; background: color-mix(in oklab, var(--color-foreground) 18%, var(--color-background)); }
          .gmv-chat-input::placeholder { color: var(--color-muted-foreground); }
          .gmv-assistant-select {
            border-radius: 999px;
            border: 1px solid color-mix(in oklab, var(--color-foreground) 12%, transparent);
            background-color: color-mix(in oklab, var(--color-foreground) 10%, var(--color-background));
            color: color-mix(in oklab, var(--color-foreground) 88%, transparent);
            cursor: pointer;
            appearance: none;
            background-image: linear-gradient(45deg, transparent 50%, var(--color-muted-foreground) 50%),
              linear-gradient(135deg, var(--color-muted-foreground) 50%, transparent 50%);
            background-position: calc(100% - 11px) calc(50% - 2px), calc(100% - 7px) calc(50% - 2px);
            background-size: 4px 4px, 4px 4px;
            background-repeat: no-repeat;
          }
          .gmv-assistant-select--toolbar {
            height: 30px;
            max-width: min(168px, 42vw);
            min-width: 88px;
            padding: 0 22px 0 10px;
            font-size: 11px;
            flex: 0 1 auto;
          }
          .gmv-assistant-select:focus-visible {
            outline: 2px solid color-mix(in oklab, var(--color-foreground) 35%, transparent);
            outline-offset: 1px;
          }
          .gmv-doc-chip {
            display: inline-block;
            max-width: 100%;
            padding: 3px 8px;
            border-radius: 999px;
            font-size: 10px;
            line-height: 1.25;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            color: color-mix(in oklab, var(--color-foreground) 85%, transparent);
            background: color-mix(in oklab, var(--color-foreground) 12%, var(--color-background));
            border: 1px solid color-mix(in oklab, var(--color-foreground) 10%, transparent);
          }
          .gmv-card {
            transition:
              height 0.38s cubic-bezier(0.22, 1, 0.36, 1),
              max-width 0.38s cubic-bezier(0.22, 1, 0.36, 1),
              border-radius 0.32s ease;
          }
          @media (prefers-reduced-motion: reduce) {
            .gmv-card { transition: none; }
          }
        `}</style>
      </div>
    </div>
  )
})

export default GlyphMoundVoiceInput
