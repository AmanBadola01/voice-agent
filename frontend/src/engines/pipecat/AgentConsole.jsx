import { useEffect, useRef, useState } from "react";
import { agentAPI } from "./agent-api.js";
import { ACCEPTED_EXTENSIONS } from "../../shared/config.js";
import { listPersonas } from "../../shared/api-client.js";
import { PERSONAS } from "../../shared/personas.js";
import { PersonaIcon } from "../../shared/Personas.jsx";

function useDemo() {
  const [demo] = useState(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("demo");
      return { empty: q === "empty", micDenied: q === "mic-denied" };
    } catch {
      return { empty: false, micDenied: false };
    }
  });
  return demo;
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="23" />
    </svg>
  );
}

function ClipIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 11.5l-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8L13 4a3.5 3.5 0 0 1 5 5l-8.3 8.3a1.8 1.8 0 0 1-2.5-2.5L14.5 7.5" />
    </svg>
  );
}

function SpeakerIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9v6h4l5 5V4L8 9H4z" />
      <path d="M16.5 8.5a5 5 0 0 1 0 7" />
    </svg>
  );
}

export default function AgentConsole({
  persona,
  onSelectPersona,
  onBrowseSessions,
  resume,
  onClearContext,
}) {
  const demo = useDemo();
  const [personaOptions] = useState(() => PERSONAS);
  const [turns, setTurns] = useState(() =>
    resume?.turns?.length
      ? resume.turns
      : agentAPI.getTranscript({ empty: demo.empty })
  );
  const [thinking, setThinking] = useState(false);
  const [speakingId, setSpeakingId] = useState(null);
  const [micState, setMicState] = useState("idle");
  const [interim, setInterim] = useState("");
  const [input, setInput] = useState("");
  const [docs, setDocs] = useState(() => agentAPI.getDocs());
  const [uploads, setUploads] = useState({});
  const [rejectMsg, setRejectMsg] = useState("");
  const [deleteMsg, setDeleteMsg] = useState("");
  const [removing, setRemoving] = useState(null);
  const [stick, setStick] = useState(true);
  const listRef = useRef(null);
  const lockRef = useRef(false);
  const fileRef = useRef(null);
  const interimRef = useRef("");

  useEffect(() => {
    if (resume?.sessionId) {
      agentAPI.setResume(resume.sessionId, resume.turns || []);
      setTurns(resume.turns || []);
    } else {
      agentAPI.beginFresh();
      setTurns(agentAPI.getTranscript({ empty: demo.empty }));
    }
  }, [resume?.sessionId, demo.empty]);

  useEffect(() => {
    agentAPI.connect(persona.id);
    return () => {
      void agentAPI.disconnectVoice();
    };
  }, [persona.id]);

  useEffect(() => {
    const offs = [
      agentAPI.on("turn", (t) => setTurns((prev) => [...prev, t])),
      agentAPI.on("thinking", setThinking),
      agentAPI.on("reply-start", (t) => setTurns((prev) => [...prev, t])),
      agentAPI.on("reply-chunk", (t) =>
        setTurns((prev) => prev.map((x) => (x.id === t.id ? t : x)))
      ),
      agentAPI.on("speaking", ({ id, on }) => setSpeakingId(on ? id : null)),
      agentAPI.on("mic", ({ state }) => setMicState(state)),
      agentAPI.on("interim", (text) => {
        interimRef.current = text;
        setInterim(text);
      }),
      agentAPI.on("upload", (u) => {
        if (u.state === "rejected") {
          setRejectMsg(u.name + " can't be read - attach a PDF, TXT, or DOCX.");
          return;
        }
        if (u.state === "done") setDocs(agentAPI.getDocs());
        setUploads((prev) => ({ ...prev, [u.id]: u }));
      }),
    ];
    listPersonas().catch(() => null);
    return () => {
      offs.forEach((off) => off());
    };
  }, []);

  useEffect(() => {
    return () => agentAPI.dispose();
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (el && stick) {
      lockRef.current = true;
      el.scrollTop = el.scrollHeight;
    }
  }, [turns, thinking, stick]);

  const onScrollList = () => {
    if (lockRef.current) {
      lockRef.current = false;
      return;
    }
    const el = listRef.current;
    if (!el) return;
    setStick(el.scrollHeight - el.scrollTop - el.clientHeight < 48);
  };

  const send = () => {
    if (!input.trim() || thinking || micState === "recording") return;
    agentAPI.sendText(input);
    setInput("");
  };

  const toggleMic = () => {
    if (micState === "recording") {
      void agentAPI.stopMic(interimRef.current);
    } else if (demo.micDenied) {
      setMicState("denied");
    } else {
      void agentAPI.startMic();
    }
  };

  const onFiles = (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    setRejectMsg("");
    void agentAPI.attachFile(f);
  };

  const onRemoveDoc = (name) => {
    if (removing) return;
    setDeleteMsg("");
    if (!window.confirm(`Remove ${name}? The file is deleted and answers stop using it.`)) {
      return;
    }
    setRemoving(name);
    agentAPI
      .removeDoc(name)
      .then((docs) => setDocs(docs))
      .catch(() => setDeleteMsg(`Couldn't remove ${name} - please try again.`))
      .finally(() => setRemoving(null));
  };

  const busy = thinking || micState === "recording";

  return (
    <div className="ac-wrap">
      <header className="ac-head">
        <span className="ac-avatar">
          <PersonaIcon id={persona.id} />
        </span>
        <div className="ac-who">
          <p className="ac-kicker">Talking to</p>
          <h2 className="ac-name">{persona.name}</h2>
        </div>
        <label className="ac-switch">
          <span>Voice</span>
          <select
            value={persona.id}
            onChange={(e) => onSelectPersona(e.target.value)}
            aria-label="Switch voice"
          >
            {personaOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </header>
      {onClearContext && (
        <button type="button" className="btn btn--glass ac-browse" onClick={onClearContext}>
          Start fresh
        </button>
      )}
      <div
        className="ac-transcript"
        ref={listRef}
        onScroll={onScrollList}
        role="log"
        aria-label="Conversation"
      >
        {turns.length === 0 && !thinking && (
          <p className="ac-empty">No messages yet - say hello below.</p>
        )}
        {turns.map((t) =>
          t.speaker === "user" ? (
            <div key={t.id} className="ac-turn ac-turn--you">
              <p className="ac-bubble">
                {t.text}
                {t.kind === "spoken" && <span className="ac-spoke"> - spoke</span>}
              </p>
            </div>
          ) : (
            <div key={t.id} className="ac-turn ac-turn--agent">
              <span
                className={speakingId === t.id ? "ac-speak ac-speak--on" : "ac-speak"}
                aria-hidden="true"
              >
                <SpeakerIcon />
              </span>
              <p className="ac-bubble">{t.text}</p>
            </div>
          )
        )}
        {thinking && <p className="ac-thinking">Agent is replying...</p>}
      </div>

      <div className="ac-live">
        <p className="ac-live__label">Live transcription</p>
        <p className={interim ? "ac-live__text ac-live__text--on" : "ac-live__text"}>
          {micState === "recording"
            ? interim || "Listening..."
            : "Turn the mic on and talk - your words appear here."}
        </p>
      </div>

      {micState === "denied" && (
        <p className="ac-error">Mic is blocked - typing still works fine.</p>
      )}
      <div className="ac-composer">
        <button
          type="button"
          className="ac-btn"
          onClick={() => fileRef.current && fileRef.current.click()}
          aria-label="Attach a document"
        >
          <ClipIcon />
        </button>
        <input
          ref={fileRef}
          type="file"
          className="ac-file"
          accept={ACCEPTED_EXTENSIONS.join(",")}
          onChange={onFiles}
          tabIndex={-1}
        />
        <input
          className="ac-input"
          type="text"
          placeholder="Type a message..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") send();
          }}
          disabled={micState === "recording"}
          aria-label="Type a message"
        />
        <button
          type="button"
          className={micState === "recording" ? "ac-btn ac-btn--rec" : "ac-btn"}
          onClick={toggleMic}
          disabled={thinking && micState !== "recording"}
          aria-label={micState === "recording" ? "Stop recording" : "Start recording"}
        >
          <MicIcon />
        </button>
        <button
          type="button"
          className="btn btn--glass ac-send"
          onClick={send}
          disabled={!input.trim() || busy}
        >
          Send
        </button>
      </div>
      {thinking && (
        <p className="ac-hint">Agent is replying - hold on a second.</p>
      )}

      <div className="ac-docs">
        <p className="ac-docs__label">Attached documents</p>
        {docs.length === 0 && Object.keys(uploads).length === 0 && (
          <p className="ac-docs__empty">None yet - attach one above.</p>
        )}
        <ul className="ac-docs__list">
          {docs.map((d) => (
            <li key={d.id} className="ac-doc">
              <span className="ac-doc__name">
                {d.name} - {d.chunks} chunks
              </span>
              <button
                type="button"
                className="ac-doc__remove"
                onClick={() => onRemoveDoc(d.name)}
                disabled={removing === d.name}
                aria-label={`Remove ${d.name}`}
                title={`Remove ${d.name}`}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        {Object.values(uploads).map((u) =>
          u.state === "done" ? (
            <p key={u.id} className="ac-ingested">
              {u.name} - ingested, {u.chunks} chunks
            </p>
          ) : (
            <div key={u.id} className="ac-upload">
              <span className="ac-upload__name">{u.name}</span>
              <span className="ac-bar">
                <span style={{ width: `${u.progress || 0}%` }} />
              </span>
            </div>
          )
        )}
        {rejectMsg && <p className="ac-error">{rejectMsg}</p>}
        {deleteMsg && <p className="ac-error">{deleteMsg}</p>}
      </div>

      <button type="button" className="ac-browse" onClick={onBrowseSessions}>
        Browse past sessions
      </button>
    </div>
  );
}
