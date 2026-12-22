// LiveKit track UI. Frontend preview only — no backend calls.
// TODO(BACKEND): fetch a room token from token_server.py, connect with
// livekit-client, and replace the sample threads below with real history.
import { useEffect, useMemo, useRef, useState } from "react";
import { AuthAPI } from "../../shared/auth.js";
import {
  deleteDocument,
  getSession,
  listPersonas,
  listSessions,
  uploadDocument,
} from "../../shared/api-client.js";
import { ACCEPTED_EXTENSIONS, apiUrl } from "../../shared/config.js";
import { DEFAULT_PERSONA_ID, getPersona, PERSONAS } from "../../shared/personas.js";
import { AGENT_NAME, SUGGESTIONS, VOICE_SAMPLE } from "./sample-data.js";
import {
  connectRoom,
  disconnectRoom,
  isRoomLive,
  onRoomState,
  selfIdentity,
  sendRoomText,
  setMicEnabled,
} from "./livekit-room.js";
import "./livekit.css";

function greetingFor(date) {
  const h = date.getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function newSessionId() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function convoGroupFor(startedAt) {
  const day = new Date(startedAt).toDateString();
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86400000).toDateString();
  if (day === today) return "Today";
  if (day === yesterday) return "Yesterday";
  return "Earlier";
}

function convoTimeFor(startedAt) {
  const d = new Date(startedAt);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function sessionToConvo(sess) {
  const persona = getPersona(sess.persona_id);
  return {
    id: sess.id,
    group: convoGroupFor(sess.started_at),
    title: persona ? persona.name : "Conversation",
    time: convoTimeFor(sess.started_at),
    live: true,
  };
}

function apiTurnToMessage(t) {
  return { id: "t-" + t.id, from: t.speaker === "assistant" ? "agent" : "user", text: t.text || "" };
}

function sessDateFor(startedAt) {
  const d = new Date(startedAt);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

function fmtDuration(startedAt, endedAt, fallbackSecs) {
  const s = new Date(startedAt).getTime();
  const e = new Date(endedAt).getTime();
  let secs = Number.isFinite(s) && Number.isFinite(e) && e > s ? Math.round((e - s) / 1000) : null;
  if (secs === null && Number.isFinite(fallbackSecs)) secs = Math.round(fallbackSecs);
  if (secs === null) return "—";
  if (secs < 60) return secs + "s";
  const m = Math.floor(secs / 60);
  if (m < 60) return m + "m " + (secs % 60) + "s";
  return Math.floor(m / 60) + "h " + (m % 60) + "m";
}

function sessionToCard(s) {
  const persona = getPersona(s.persona_id);
  return {
    id: s.id,
    title: persona ? persona.name : "Conversation",
    persona: persona ? persona.name : "",
    date: sessDateFor(s.started_at),
    turns: s.turn_count || 0,
    duration: fmtDuration(s.started_at, s.ended_at, null),
    summary: s.summary || "",
  };
}

function SparkIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2c.7 5.1 3.4 7.8 8.5 8.5-5.1.7-7.8 3.4-8.5 8.5-.7-5.1-3.4-7.8-8.5-8.5 5.1-.7 7.8-3.4 8.5-8.5z" />
      <path
        d="M19 2c.25 1.8 1.2 2.75 3 3-1.8.25-2.75 1.2-3 3-.25-1.8-1.2-2.75-3-3 1.8-.25 2.75-1.2 3-3z"
        opacity="0.7"
      />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="23" />
      <line x1="8" y1="23" x2="16" y2="23" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M3.4 20.4 21.5 12 3.4 3.6l2.6 7.1 9 1.3-9 1.3-2.6 7.1z" />
    </svg>
  );
}

function KeyboardIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="6" width="20" height="12" rx="2.5" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <line x1="16.5" y1="16.5" x2="21" y2="21" />
    </svg>
  );
}

function ClipIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 11.5l-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8L13 4a3.5 3.5 0 0 1 5 5l-8.3 8.3a1.8 1.8 0 0 1-2.5-2.5L14.5 7.5" />
    </svg>
  );
}

function SwapIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 3L4 7l4 4" />
      <path d="M4 7h16" />
      <path d="M16 21l4-4-4-4" />
      <path d="M20 17H4" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18" />
      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <line x1="10" y1="11" x2="10" y2="17" />
      <line x1="14" y1="11" x2="14" y2="17" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 12.5l5 5L20 6.5" />
    </svg>
  );
}

function XIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

// Two-step delete: a quiet trash button expands into Confirm + Cancel so a
// stray tap can never erase a conversation.
function DeleteButton({ label, confirmLabel, onDelete, disabled }) {
  const [expanded, setExpanded] = useState(false);
  if (!expanded) {
    return (
      <button
        type="button"
        className="lk-del"
        onClick={() => setExpanded(true)}
        disabled={disabled}
        aria-label={label || "Delete"}
        title={label || "Delete"}
      >
        <TrashIcon />
      </button>
    );
  }
  return (
    <span className="lk-del__group">
      <button
        type="button"
        className="lk-del lk-del--confirm"
        onClick={() => {
          setExpanded(false);
          onDelete();
        }}
        disabled={disabled}
        aria-label={confirmLabel || "Confirm delete"}
      >
        <CheckIcon />
        <span>{confirmLabel || "Confirm"}</span>
      </button>
      <button
        type="button"
        className="lk-del lk-del--cancel"
        onClick={() => setExpanded(false)}
        aria-label="Cancel delete"
        title="Cancel"
      >
        <XIcon />
      </button>
    </span>
  );
}

// Header assistant switcher: sits beside the Talk button and lists every
// assistant so the user can switch mid-conversation. Styled with the lk-
// theme variables so it follows light/dark automatically.
function AssistantPicker({ current, onPick }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open ]);
  return (
    <div className="lk-pick" ref={rootRef}>
      <button
        type="button"
        className="lk-pick__trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Switch assistant, current: ${current.name}`}
        title="Switch assistant"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="lk-pick__cur">{current.name}</span>
        <ChevronIcon />
      </button>
      {open && (
        <div className="lk-pick__menu" role="menu" aria-label="Switch assistant">
          {PERSONAS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="menuitemradio"
              aria-checked={p.id === current.id}
              className={p.id === current.id ? "lk-pick__item lk-pick__item--current" : "lk-pick__item"}
              onClick={() => {
                setOpen(false);
                onPick(p);
              }}
            >
              <span className="lk-pick__text">
                <span className="lk-pick__name">{p.name}</span>
                <span className="lk-pick__blurb">{p.blurb}</span>
              </span>
              {p.id === current.id && (
                <span className="lk-pick__check" aria-hidden="true">
                  ✓
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// App rail: Home is the chat view; the other three switch the main panel.
const RAIL_ITEMS = [
  {
    id: "chat",
    label: "Home",
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <rect x="3" y="3" width="8" height="8" rx="1.5" />
        <rect x="13" y="3" width="8" height="8" rx="1.5" />
        <rect x="3" y="13" width="8" height="8" rx="1.5" />
        <rect x="13" y="13" width="8" height="8" rx="1.5" />
      </svg>
    ),
  },
  {
    id: "personas",
    label: "Personas",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5" />
        <circle cx="17" cy="9" r="2.5" />
        <path d="M16 15c2.6.2 4.6 1.7 5.3 4.2" />
      </svg>
    ),
  },
  {
    id: "sessions",
    label: "Past sessions",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    ),
  },
  {
    id: "about",
    label: "About",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5" />
        <path d="M12 8h.01" />
      </svg>
    ),
  },
];

function IconRail({ view, onSelect, onSwitchEngine, onSignOut, theme, onToggleTheme }) {
  const toLight = theme !== "light";
  return (
    <nav className="lk-rail" aria-label="App">
      {RAIL_ITEMS.map((item) => (
        <button
          key={item.id}
          type="button"
          className={view === item.id ? "lk-rail__btn lk-rail__btn--active" : "lk-rail__btn"}
          onClick={() => onSelect(item.id)}
          title={item.label}
          aria-label={item.label}
          aria-current={view === item.id ? "page" : undefined}
        >
          {item.icon}
        </button>
      ))}
      <div className="lk-rail__bottom">
        <span className="lk-rail__sep" aria-hidden="true" />
        <button
          type="button"
          className="lk-rail__btn"
          onClick={onToggleTheme}
          title={toLight ? "Switch to light theme" : "Switch to dark theme"}
          aria-label={toLight ? "Switch to light theme" : "Switch to dark theme"}
        >
          {toLight ? <SunIcon /> : <MoonIcon />}
        </button>
        <button
          type="button"
          className="lk-rail__btn"
          onClick={onSwitchEngine}
          title="Switch to Pipecat"
          aria-label="Switch to Pipecat"
        >
          <SwapIcon />
        </button>
        <button
          type="button"
          className="lk-rail__btn"
          onClick={onSignOut}
          title="Sign out"
          aria-label="Sign out"
        >
          <LogoutIcon />
        </button>
      </div>
    </nav>
  );
}

function AgentAvatar({ size = "md" }) {
  return (
    <span className={`lk-avatar lk-avatar--${size}`} aria-hidden="true">
      <SparkIcon />
    </span>
  );
}

const WAVE_BARS = [
  10, 16, 9, 20, 14, 26, 18, 30, 22, 15, 28, 19, 32, 24, 16, 29, 21, 13, 25, 17, 30, 23, 12, 27, 18, 14, 22,
];

function Waveform({ paused }) {
  return (
    <div className={paused ? "lk-wave lk-wave--paused" : "lk-wave"} aria-hidden="true">
      {WAVE_BARS.map((h, i) => (
        <span key={i} style={{ height: `${h}px`, animationDelay: `${(i % 9) * 0.12}s` }} />
      ))}
    </div>
  );
}

function PersonasView({ personas, playingId, onPlay, onChat }) {
  return (
    <div className="lk-view">
      <h2 className="lk-view__title">Assistants</h2>
      <p className="lk-view__sub">Every assistant in this project. Pick one to start talking.</p>
      <div className="lk-pers-grid">
        {personas.map((p) => (
          <article key={p.id} className="lk-pers-card">
            <h3>{p.name}</h3>
            <p className="lk-pers-card__blurb">{p.blurb}</p>
            <div className="lk-pers-card__topics">
              {p.topics.map((t) => (
                <span key={t}>{t}</span>
              ))}
            </div>
            <button type="button" className="lk-pers-card__preview" onClick={() => onPlay(p)}>
              {playingId === p.id ? "Playing…" : "Play voice sample"}
            </button>
            <button type="button" className="lk-pers-card__chat" onClick={() => onChat(p)}>
              Chat with {p.name}
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}

function SessionsView({ sessions, onOpen, onResume, onDelete, deletingId, deleteError }) {
  return (
    <div className="lk-view">
      <h2 className="lk-view__title">Past sessions</h2>
      <p className="lk-view__sub">Your previous conversations, newest first.</p>
      {deleteError && (
        <p className="lk-attach__error" role="alert">
          {deleteError}
        </p>
      )}
      <div className="lk-sess-list">
        {sessions.length === 0 && <p className="lk-sess-row__summary">No past sessions yet.</p>}
        {sessions.map((s) => (
          <article key={s.id} className="lk-sess-card">
            <button type="button" className="lk-sess-open" onClick={() => onOpen(s.id)}>
              <span className="lk-sess-row__main">
                <span className="lk-sess-row__title">{s.title}</span>
                <span className="lk-sess-row__meta">
                  {s.persona} · {s.date} · {s.turns} turns
                </span>
              </span>
              <span className="lk-sess-row__summary">
                {s.summary && s.summary.length > 140 ? s.summary.slice(0, 140) + "…" : s.summary}
              </span>
            </button>
            <button type="button" className="lk-sess-resume" onClick={() => onResume(s.id)}>
              ↺ Resume
            </button>
            <DeleteButton
              label={"Delete " + s.title}
              onDelete={() => onDelete(s.id)}
              disabled={deletingId === s.id}
            />
          </article>
        ))}
      </div>
    </div>
  );
}

// Mirrors the Pipecat past-session detail: back link, title + meta, resume
// action, summary, metrics, and the full labelled transcript.
function SessionDetailView({ session, onBack, onResume }) {
  const turns = session.messages || [];
  return (
    <div className="lk-view">
      <button type="button" className="lk-detail-back" onClick={onBack}>
        ← All sessions
      </button>
      <h2 className="lk-view__title">{session.title}</h2>
      <p className="lk-view__sub">
        {session.persona} · {session.date} · {session.turns} turns · {session.duration}
      </p>
      <div className="lk-detail-actions">
        <button type="button" className="lk-detail-resume" onClick={() => onResume(session.id)}>
          ↺ Resume this conversation
        </button>
      </div>
      <div className="lk-detail-block">
        <h3>Summary</h3>
        <p>{session.summary || "Summary is still generating — check back shortly."}</p>
      </div>
      <div className="lk-detail-block">
        <h3>Metrics</h3>
        <ul className="lk-detail-rows">
          <li>
            <b>Turns</b>
            <span>{session.turns}</span>
          </li>
          <li>
            <b>Duration</b>
            <span>{session.duration}</span>
          </li>
        </ul>
      </div>
      <div className="lk-detail-block">
        <h3>Conversation · {session.turns} turns</h3>
        {turns.length === 0 ? (
          <p className="lk-detail-empty">No turns saved for this call.</p>
        ) : (
          <div className="lk-detail-turns">
            {turns.map((t) => (
              <div
                key={t.id}
                className={
                  t.from === "user" ? "lk-detail-turn lk-detail-turn--you" : "lk-detail-turn"
                }
              >
                <span className="lk-detail-who">{t.from === "user" ? "You" : session.persona}</span>
                <p className="lk-detail-bubble">{t.text}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AboutView() {
  return (
    <div className="lk-view">
      <h2 className="lk-view__title">About this project</h2>
      <p className="lk-view__sub">Vocari is a voice call center in your browser.</p>
      <div className="lk-about">
        <section className="lk-about__block">
          <h3>How a call works</h3>
          <ol>
            <li>
              <b>You speak</b>
              <span>Talk normally, hands-free, in any quiet room.</span>
            </li>
            <li>
              <b>The agent listens</b>
              <span>Your voice becomes text in about a second.</span>
            </li>
            <li>
              <b>The agent replies</b>
              <span>It reads your past calls and documents, then answers aloud.</span>
            </li>
            <li>
              <b>Memory saves it</b>
              <span>Every call is summarized for next time.</span>
            </li>
          </ol>
        </section>
        <section className="lk-about__block">
          <h3>Two voice engines</h3>
          <p>
            Switch engines anytime from the sidebar. <b>Pipecat</b> is the classic
            track; <b>LiveKit</b> is this new interface. Assistants, documents,
            and memory are shared between both.
          </p>
        </section>
        <section className="lk-about__block">
          <h3>Inside the box</h3>
          <ul>
            <li>
              <b>React</b>
              <span>The interface you are looking at.</span>
            </li>
            <li>
              <b>LiveKit</b>
              <span>Real-time voice rooms for this track.</span>
            </li>
            <li>
              <b>Pipecat</b>
              <span>Voice pipeline for the classic track.</span>
            </li>
            <li>
              <b>Shared memory</b>
              <span>Past calls and summaries both engines read.</span>
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}

export default function LivekitSection({ onBack, onSignOut, theme, onToggleTheme }) {
  const dark = theme !== "light";
  const appClass = dark ? "lk-app lk-dark" : "lk-app";
  const [mode, setMode] = useState("chat");
  const [view, setView] = useState("chat");
  const [convoId, setConvoId] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [query, setQuery] = useState("");
  const [input, setInput] = useState("");
  const [drafts, setDrafts] = useState([]);
  const [extraTurns, setExtraTurns] = useState({});
  const [listOpen, setListOpen] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [attachments, setAttachments] = useState([]);
  const [attachError, setAttachError] = useState("");
  const [assistantId, setAssistantId] = useState(DEFAULT_PERSONA_ID);
  const assistant = useMemo(() => getPersona(assistantId), [assistantId]);
  const [apiConvos, setApiConvos] = useState([]);
  const [apiSessions, setApiSessions] = useState([]);
  const [livePersonas, setLivePersonas] = useState(null);
  const [playingId, setPlayingId] = useState(null);
  const [apiThreads, setApiThreads] = useState({});
  const [sessDetail, setSessDetail] = useState(null);
  const [sessLoading, setSessLoading] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [sessDeleteError, setSessDeleteError] = useState("");
  const [roomStatus, setRoomStatus] = useState("idle");
  const [roomError, setRoomError] = useState("");
  const [liveSpoken, setLiveSpoken] = useState("");
  const threadRef = useRef(null);
  const fileRef = useRef(null);
  const liveIdRef = useRef(null);
  const roomSessionRef = useRef(null);
  const previewAudioRef = useRef(null);

  const userName = useMemo(() => {
    try {
      const name = AuthAPI.getUser()?.displayName || "";
      return name.trim().split(/\s+/)[0] || "";
    } catch {
      return "";
    }
  }, []);
  const greeting = useMemo(() => greetingFor(new Date()), []);

  const convos = useMemo(() => [...drafts, ...apiConvos], [drafts, apiConvos]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return convos;
    return convos.filter((c) => c.title.toLowerCase().includes(q));
  }, [convos, query]);
  const groups = useMemo(() => {
    const out = [];
    for (const c of visible) {
      let g = out.find((g) => g.name === c.group);
      if (!g) {
        g = { name: c.group, items: [] };
        out.push(g);
      }
      g.items.push(c);
    }
    return out;
  }, [visible]);

  const sessCards = useMemo(() => apiSessions.map(sessionToCard), [apiSessions]);

  const activeConvo = convos.find((c) => c.id === convoId) || null;
  const thread = useMemo(() => {
    if (!activeConvo) return [];
    const base = activeConvo.live ? apiThreads[activeConvo.id] || [] : activeConvo.messages || [];
    return [...base, ...(extraTurns[activeConvo.id] || [])];
  }, [activeConvo, apiThreads, extraTurns]);

  const threadTail = thread.length === 0 ? 0 : thread[thread.length - 1].text.length;
  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread.length, threadTail, convoId]);

  const refreshSessions = () => {
    listSessions(50)
      .then((data) => {
        const rows = data.sessions || [];
        const live = rows.map(sessionToConvo);
        setApiSessions(rows);
        setApiConvos(live);
        const ids = new Set(live.map((c) => c.id));
        setDrafts((prev) => prev.filter((d) => !ids.has(d.id)));
      })
      .catch(() => {});
  };

  useEffect(() => {
    refreshSessions();
  }, []);

  useEffect(() => {
    listPersonas()
      .then((data) => {
        setLivePersonas(
          (data.personas || []).map((p) => ({
            id: p.id,
            name: p.display_name,
            blurb: p.description,
            topics: p.topics || [],
          }))
        );
      })
      .catch(() => setLivePersonas(null));
  }, []);

  const stopPreview = () => {
    try {
      if (previewAudioRef.current) previewAudioRef.current.pause();
    } catch {
      /* ignore */
    }
    previewAudioRef.current = null;
    setPlayingId(null);
  };

  const playPreview = (persona) => {
    if (playingId === persona.id) {
      stopPreview();
      return;
    }
    stopPreview();
    const audio = new Audio(apiUrl(`/api/personas/${encodeURIComponent(persona.id)}/preview`));
    previewAudioRef.current = audio;
    setPlayingId(persona.id);
    audio.onended = () => {
      if (previewAudioRef.current === audio) stopPreview();
    };
    audio.onerror = () => {
      if (previewAudioRef.current === audio) stopPreview();
    };
    audio.play().catch(() => {
      if (previewAudioRef.current === audio) stopPreview();
    });
  };

  useEffect(
    () =>
      onRoomState((next, err) => {
        setRoomStatus(next);
        setRoomError(next === "error" ? err : "");
      }),
    []
  );

  useEffect(
    () => () => {
      disconnectRoom();
      try {
        if (previewAudioRef.current) previewAudioRef.current.pause();
      } catch {
        /* ignore */
      }
    },
    []
  );

  const startTalk = async () => {
    let id = convoId;
    if (!activeConvo) {
      id = newSessionId();
      setDrafts((prev) => [
        { id, group: "Today", title: `Call with ${assistant.name}`, time: "now", messages: [] },
        ...prev,
      ]);
      setConvoId(id);
    }
    liveIdRef.current = id;
    setLiveSpoken("");
    const ok = await ensureRoom(id);
    if (!ok) return;
    try {
      await setMicEnabled(true);
      setMicOn(true);
    } catch {
      setMicOn(false);
      setRoomError("Microphone blocked — check the browser permission. You can still type.");
    }
    setMode("voice");
  };

  const endVoice = async () => {
    setMode("chat");
    setMicOn(true);
    await disconnectRoom();
    roomSessionRef.current = null;
    refreshSessions();
  };

  const voiceToChat = async () => {
    try {
      await setMicEnabled(false);
    } catch {
      /* already gone */
    }
    setMicOn(false);
    setMode("chat");
  };

  const toggleMic = async () => {
    const next = !micOn;
    try {
      await setMicEnabled(next);
      setMicOn(next);
    } catch {
      setRoomError("Microphone blocked — check the browser permission.");
    }
  };

  const appendLiveReply = (text, participantInfo, streamId) => {
    const id = liveIdRef.current;
    if (!id || !text) return;
    const from =
      participantInfo && participantInfo.identity === selfIdentity() ? "user" : "agent";
    if (from === "agent") setLiveSpoken(text);
    const turnId = `r-${streamId || "local"}`;
    setExtraTurns((prev) => {
      const turns = prev[id] || [];
      const ix = turns.findIndex((t) => t.id === turnId);
      if (ix >= 0) {
        if (turns[ix].text === text) return prev;
        const next = turns.slice();
        next[ix] = { ...next[ix], text };
        return { ...prev, [id]: next };
      }
      const last = turns[turns.length - 1];
      if (last && last.from === from && last.text === text) return prev;
      return { ...prev, [id]: [...turns, { id: turnId, from, text }] };
    });
  };

  const ensureRoom = async (sessionId) => {
    liveIdRef.current = sessionId;
    if (isRoomLive() && roomSessionRef.current === sessionId) return true;
    await disconnectRoom();
    try {
      await connectRoom({ personaId: assistantId, sessionId, onReply: appendLiveReply });
      roomSessionRef.current = sessionId;
      return true;
    } catch {
      roomSessionRef.current = null;
      return false;
    }
  };

  const send = async (text) => {
    const clean = String(text || "").trim();
    if (!clean) return;
    let id = convoId;
    if (!activeConvo) {
      id = newSessionId();
      const title = clean.length > 42 ? `${clean.slice(0, 42)}…` : clean;
      setDrafts((prev) => [{ id, group: "Today", title, time: "now", messages: [] }, ...prev]);
      setConvoId(id);
    }
    const stamp = Date.now();
    const userTurn = { id: `u-${stamp}`, from: "user", text: clean };
    // TODO(BACKEND): upload attachments[] to the documents API with the message.
    setExtraTurns((prev) => ({ ...prev, [id]: [...(prev[id] || []), userTurn] }));
    setInput("");
    const ok = await ensureRoom(id);
    if (!ok) return;
    try {
      await sendRoomText(clean);
    } catch {
      setRoomError("Message not sent — the room connection dropped. Try again.");
    }
  };

  const pickConvo = (id) => {
    setConvoId(id);
    setView("chat");
    setListOpen(false);
    const convo = convos.find((c) => c.id === id);
    if (convo && convo.live && !apiThreads[id]) {
      getSession(id)
        .then((data) => {
          setApiThreads((prev) => ({ ...prev, [id]: (data.turns || []).map(apiTurnToMessage) }));
        })
        .catch(() => {
          setApiThreads((prev) => ({ ...prev, [id]: [] }));
        });
    }
  };

  const openSession = (id) => {
    // Opens the transcript now; the next send joins with this id so the
    // worker continues the same session with full context.
    pickConvo(id);
  };

  const deleteSessionById = async (id) => {
    const accountId = AuthAPI.getAccountId();
    const headers = accountId ? { "X-Vocari-User": accountId } : {};
    const res = await fetch(apiUrl(`/api/sessions/${encodeURIComponent(id)}`), {
      method: "DELETE",
      headers,
    });
    if (!res.ok) throw new Error("delete failed (" + res.status + ")");
  };

  const handleDeleteSession = async (id) => {
    setDeletingId(id);
    setSessDeleteError("");
    try {
      await deleteSessionById(id);
    } catch {
      setDeletingId(null);
      setSessDeleteError("Couldn't delete that session — try again.");
      return;
    }
    setDeletingId(null);
    setApiSessions((prev) => prev.filter((s) => s.id !== id));
    setApiConvos((prev) => prev.filter((c) => c.id !== id));
    setApiThreads((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setDrafts((prev) => prev.filter((d) => d.id !== id));
    if (convoId === id) setConvoId(null);
    if (sessionId === id) setSessionId(null);
    if (roomSessionRef.current === id) {
      roomSessionRef.current = null;
      disconnectRoom();
    }
  };

  const onFiles = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    setAttachError("");
    for (const f of files) {
      const lower = (f.name || "").toLowerCase();
      if (!ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
        setAttachError(`${f.name} can't be read — attach a PDF, TXT, or DOCX.`);
        continue;
      }
      const chip = {
        id: `att-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6)}`,
        name: f.name,
        status: "uploading",
      };
      setAttachments((prev) => [...prev, chip]);
      try {
        const res = await uploadDocument(f);
        setAttachments((prev) =>
          prev.map((a) => (a.id === chip.id ? { ...a, status: "ready", chunks: res.chunks } : a))
        );
      } catch {
        setAttachments((prev) => prev.map((a) => (a.id === chip.id ? { ...a, status: "error" } : a)));
        setAttachError(`${f.name} didn't upload — is the API server running?`);
      }
    }
  };

  const removeAttachment = (chip) => {
    setAttachments((prev) => prev.filter((a) => a.id !== chip.id));
    if (chip.status === "ready") {
      deleteDocument(chip.name).catch(() => {});
    }
  };

  const selectView = (id) => {
    stopPreview();
    setSessionId(null);
    setView(id);
  };

  // Header dropdown switch: when the room is live, rejoin it with the new
  // persona (the worker announces the handover itself); otherwise the new
  // assistant applies to the next join.
  const switchAssistant = async (persona) => {
    if (persona.id === assistantId) return;
    setAssistantId(persona.id);
    setView("chat");
    if (!activeConvo) {
      chatWithPersona(persona);
      return;
    }
    if (isRoomLive()) {
      const id = activeConvo.id;
      liveIdRef.current = id;
      roomSessionRef.current = null;
      await disconnectRoom();
      try {
        await connectRoom({ personaId: persona.id, sessionId: id, onReply: appendLiveReply });
        roomSessionRef.current = id;
      } catch {
        roomSessionRef.current = null;
      }
      return;
    }
    if (!activeConvo.live) {
      const stamp = Date.now();
      const turn = {
        id: `sw-${stamp}`,
        from: "agent",
        text: `You're now talking to ${persona.name}. ${persona.blurb}`,
      };
      setExtraTurns((prev) => ({ ...prev, [activeConvo.id]: [...(prev[activeConvo.id] || []), turn] }));
    }
  };

  const chatWithPersona = (persona) => {
    const stamp = Date.now();
    const id = `persona-${persona.id}-${stamp}`;
    setAssistantId(persona.id);
    setDrafts((prev) => [
      {
        id,
        group: "Today",
        title: persona.name,
        time: "now",
        messages: [
          { id: `g-${stamp}`, from: "agent", text: `Hi, I'm ${persona.name}. ${persona.blurb}` },
        ],
      },
      ...prev,
    ]);
    setConvoId(id);
    setView("chat");
  };

  if (mode === "voice") {
    return (
      <div className={appClass}>
        <IconRail
          view={view}
          onSelect={selectView}
          onSwitchEngine={onBack}
          onSignOut={onSignOut}
          theme={theme}
          onToggleTheme={onToggleTheme}
        />
        <main className="lk-voice" aria-label={`${AGENT_NAME} voice call`}>
          <div className={micOn ? "lk-orb" : "lk-orb lk-orb--muted"} aria-hidden="true">
            <span className="lk-orb__ring lk-orb__ring--3" />
            <span className="lk-orb__ring lk-orb__ring--2" />
            <span className="lk-orb__ring lk-orb__ring--1" />
            <span className="lk-orb__core">
              <SparkIcon />
            </span>
          </div>
          <p className="lk-voice__status">
            <span className={micOn ? "lk-dot lk-dot--on" : "lk-dot"} />
            {micOn ? "Listening…" : "Mic off"}
          </p>
          <Waveform paused={!micOn} />
          {liveSpoken ? (
            <p className="lk-voice__quote">“{liveSpoken}”</p>
          ) : (
            <p className="lk-voice__quote lk-voice__quote--waiting">“Waiting for {AGENT_NAME}…”</p>
          )}
          <div className="lk-voice__controls">
            <button
              type="button"
              className={micOn ? "lk-round" : "lk-round lk-round--off"}
              onClick={toggleMic}
              aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
              aria-pressed={!micOn}
            >
              <MicIcon />
            </button>
            <button
              type="button"
              className="lk-round lk-round--end"
              onClick={endVoice}
              aria-label="End voice preview"
            >
              ✕
            </button>
            <button
              type="button"
              className="lk-round"
              onClick={voiceToChat}
              aria-label="Back to text chat"
            >
              <KeyboardIcon />
            </button>
          </div>
        </main>
        <aside className="lk-heard" aria-label={`${AGENT_NAME} heard`}>
          <header className="lk-heard__head">
            <AgentAvatar size="sm" />
            <div>
              <p className="lk-heard__name">{AGENT_NAME}</p>
              <p className="lk-heard__sub">
                <span className="lk-dot lk-dot--on" /> Listening for a task…
              </p>
            </div>
          </header>
          <p className="lk-heard__label">{AGENT_NAME} heard</p>
          <div className="lk-heard__box">
            {thread.length === 0 ? (
              <p className="lk-heard__hint">{VOICE_SAMPLE.heardNote}</p>
            ) : (
              thread.slice(-3).map((m) => (
                <p key={m.id} className="lk-heard__hint">
                  {m.from === "user" ? "You: " : `${assistant.name}: `}
                  {m.text}
                </p>
              ))
            )}
          </div>
          <p className="lk-heard__preview">Voice preview — LiveKit room connects here.</p>
        </aside>
      </div>
    );
  }

  const openSessionDetail = (id) => {
    setSessionId(id);
    setSessDetail(null);
    setSessLoading(true);
    getSession(id)
      .then((data) => {
        let metrics = null;
        try {
          metrics = data.metrics ? JSON.parse(data.metrics) : null;
        } catch {
          metrics = null;
        }
        const persona = getPersona(data.persona_id);
        setSessDetail({
          id: data.id,
          title: persona ? persona.name : "Conversation",
          persona: persona ? persona.name : "",
          date: sessDateFor(data.started_at),
          turns: (data.turns || []).length,
          duration: fmtDuration(data.started_at, data.ended_at, metrics ? metrics.duration_s : null),
          summary: data.summary || "",
          messages: (data.turns || []).map((t) => ({
            id: `d-${t.id}`,
            from: t.speaker,
            text: t.text || "",
          })),
        });
      })
      .catch(() => setSessDetail({ failed: true }))
      .finally(() => setSessLoading(false));
  };

  return (
    <div className={appClass}>
      <IconRail
        view={view}
        onSelect={selectView}
        onSwitchEngine={onBack}
        onSignOut={onSignOut}
        theme={theme}
        onToggleTheme={onToggleTheme}
      />
      {view === "chat" && (
      <aside className={listOpen ? "lk-convos lk-convos--open" : "lk-convos"} aria-label="Conversations">
        <header className="lk-convos__head">
          <h2>Conversations</h2>
          <button
            type="button"
            className="lk-new"
            onClick={() => {
              setConvoId(null);
              setView("chat");
              setListOpen(false);
            }}
          >
            <span className="lk-new__dot" aria-hidden="true" /> New
          </button>
        </header>
        <label className="lk-search">
          <SearchIcon />
          <input
            type="search"
            placeholder="Search conversations"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search conversations"
          />
        </label>
        <div className="lk-convos__list">
          {groups.length === 0 && (<p className="lk-convos__empty">{query.trim() ? "No matches." : "No conversations yet."}</p>)}
          {groups.map((g) => (
            <section key={g.name}>
              <h3 className="lk-convos__group">{g.name}</h3>
              {g.items.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={c.id === convoId ? "lk-convo lk-convo--active" : "lk-convo"}
                  onClick={() => pickConvo(c.id)}
                  aria-current={c.id === convoId ? "true" : undefined}
                >
                  <AgentAvatar size="sm" />
                  <span className="lk-convo__text">
                    <span className="lk-convo__title">{c.title}</span>
                    <span className="lk-convo__time">{c.time}</span>
                  </span>
                </button>
              ))}
            </section>
          ))}
        </div>
      </aside>
      )}
      <main className="lk-main">
        <header className="lk-main__head">
          <button
            type="button"
            className="lk-list-toggle"
            onClick={() => setListOpen((v) => !v)}
            aria-label="Toggle conversations"
            aria-expanded={listOpen}
          >
            ☰
          </button>
          <AgentAvatar />
          <div className="lk-main__who">
            <p className="lk-main__name">{AGENT_NAME}</p>
          </div>
          <div className="lk-main__actions">
            <button type="button" className="lk-talk" onClick={startTalk}>
              <span className="lk-talk__mic" aria-hidden="true">
                <MicIcon />
              </span>
              Talk to {AGENT_NAME}
            </button>
            <AssistantPicker current={assistant} onPick={switchAssistant} />
            <div className="lk-head-actions">
              <button
                type="button"
                className="lk-head-btn"
                onClick={onToggleTheme}
                aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
                title={dark ? "Switch to light theme" : "Switch to dark theme"}
              >
                {dark ? <SunIcon /> : <MoonIcon />}
              </button>
              <button
                type="button"
                className="lk-head-btn"
                onClick={onBack}
                aria-label="Switch to Pipecat"
                title="Switch to Pipecat"
              >
                <SwapIcon />
              </button>
              <button
                type="button"
                className="lk-head-btn"
                onClick={onSignOut}
                aria-label="Sign out"
                title="Sign out"
              >
                <LogoutIcon />
              </button>
            </div>
          </div>
        </header>

        {view === "personas" ? (
          <PersonasView
            personas={livePersonas || PERSONAS}
            playingId={playingId}
            onPlay={playPreview}
            onChat={chatWithPersona}
          />
        ) : view === "sessions" ? (
          sessionId ? (
            sessLoading || !sessDetail ? (
              <div className="lk-view">
                <button type="button" className="lk-detail-back" onClick={() => setSessionId(null)}>
                  ← All sessions
                </button>
                <p className="lk-view__sub">
                  {sessDetail && sessDetail.failed ? "Couldn't load this session." : "Loading session…"}
                </p>
              </div>
            ) : (
              <SessionDetailView
                session={sessDetail}
                onBack={() => setSessionId(null)}
                onResume={openSession}
              />
            )
          ) : (
            <SessionsView
              sessions={sessCards}
              onOpen={openSessionDetail}
              onResume={openSession}
              onDelete={handleDeleteSession}
              deletingId={deletingId}
              deleteError={sessDeleteError}
            />
          )
        ) : view === "about" ? (
          <AboutView />
        ) : activeConvo ? (
          <div className="lk-thread" ref={threadRef} role="log" aria-label={activeConvo.title}>
            {thread.map((m) =>
              m.from === "user" ? (
                <div key={m.id} className="lk-turn lk-turn--user">
                  <p className="lk-bubble lk-bubble--user">{m.text}</p>
                </div>
              ) : (
                <div key={m.id} className="lk-turn lk-turn--agent">
                  <AgentAvatar size="sm" />
                  <p className="lk-bubble lk-bubble--agent">{m.text}</p>
                </div>
              )
            )}
          </div>
        ) : (
          <div className="lk-greet">
            <AgentAvatar size="lg" />
            <h1>
              {greeting}
              {userName ? `, ${userName}` : ""}
            </h1>
            <p>Ask anything or hand {AGENT_NAME} a task.</p>
          </div>
        )}

        {view === "chat" && (
          <footer className="lk-foot">
            <div className="lk-chips" role="group" aria-label="Suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" className="lk-chip" onClick={() => setInput(s)}>
                  <span className="lk-chip__spark" aria-hidden="true">
                    <SparkIcon />
                  </span>
                  {s}
                </button>
              ))}
            </div>
            {attachments.length > 0 && (
              <div className="lk-attach" aria-label="Attached documents">
                {attachments.map((a) => (
                  <span key={a.id} className="lk-attach__chip">
                    {a.name}
                    {a.status === "uploading" ? "…" : ""}
                    <button
                      type="button"
                      onClick={() => removeAttachment(a)}
                      aria-label={`Remove ${a.name}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            {attachError && (
              <p className="lk-attach__error" role="alert">
                {attachError}
              </p>
            )}
            {roomError && (
              <p className="lk-attach__error" role="alert">
                {roomError}
              </p>
            )}
            <form
              className="lk-composer"
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
            >
              <button
                type="button"
                className="lk-composer__side"
                onClick={() => fileRef.current && fileRef.current.click()}
                aria-label="Attach documents"
                title="Attach documents"
              >
                <ClipIcon />
              </button>
              <input
                ref={fileRef}
                type="file"
                className="lk-file"
                accept={ACCEPTED_EXTENSIONS.join(",")}
                multiple
                onChange={onFiles}
                tabIndex={-1}
                aria-hidden="true"
              />
              <input
                className="lk-composer__input"
                type="text"
                placeholder="Ask anything…"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                aria-label="Message"
              />
              <button
                type="button"
                className="lk-composer__side"
                onClick={startTalk}
                aria-label="Start voice chat"
              >
                <MicIcon />
              </button>
              <button
                type="submit"
                className="lk-send"
                aria-label="Send message"
                disabled={!input.trim() || roomStatus === "connecting"}
              >
                <SendIcon />
              </button>
            </form>
          </footer>
        )}
      </main>
    </div>
  );
}
