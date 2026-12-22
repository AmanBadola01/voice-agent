import { useCallback, useEffect, useRef, useState } from 'react';
import Equalizer from './Equalizer.jsx';
import { initHero } from './hero.js';
import SessionsSection from './Sessions.jsx';
import AgentSection from '../engines/pipecat/Agent.jsx';
import LivekitSection from '../engines/livekit/LivekitSection.jsx';
import PersonasSection from './Personas.jsx';
import { getPersona, resolvePersonaId } from './personas.js';

const SECTIONS = [
  { id: 'agent', label: 'Agent' },
  { id: 'personas', label: 'Personas' },
  { id: 'sessions', label: 'Past sessions' },
  { id: 'about', label: 'About' },
];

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

// Bottom-left action dock: engine switch + sign out live here so they sit
// in the same region as the LiveKit rail's bottom buttons.
function EngineDock({ onSwitchEngine, onSignOut }) {
  return (
    <div className="engine-dock" aria-label="Engine and account">
      <button
        type="button"
        className="engine-dock__btn"
        onClick={onSwitchEngine}
        title="Switch to LiveKit"
        aria-label="Switch to LiveKit"
      >
        <SwapIcon />
      </button>
      <button
        type="button"
        className="engine-dock__btn"
        onClick={onSignOut}
        title="Sign out"
        aria-label="Sign out"
      >
        <LogoutIcon />
      </button>
    </div>
  );
}

function Nav({ active, onSelect }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const pick = (id) => {
    onSelect(id);
    setMenuOpen(false);
  };
  return (
    <header className="nav" id="nav">
      <button type="button" className="brand brand--btn" onClick={() => pick('home')} aria-label="Vocari home">
        <div className="brand__mark" aria-hidden="true">
          <span></span>
          <span></span>
          <span></span>
        </div>
        <span>Vocari</span>
      </button>
      <nav className="nav__links" aria-label="Primary">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={'nav__link' + (active === s.id ? ' nav__link--active' : '')}
            aria-current={active === s.id ? 'page' : undefined}
            onClick={() => pick(s.id)}
          >
            {s.label}
          </button>
        ))}
      </nav>
      <button
        className="nav__burger"
        type="button"
        aria-label="Menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((o) => !o)}
      >
        <span></span>
        <span></span>
      </button>
      {menuOpen && (
        <div className="nav__menu" role="menu" aria-label="Sections">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              role="menuitemradio"
              aria-checked={active === s.id}
              onClick={() => pick(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
    </header>
  );
}

function HeroCopy({ onTryAgent }) {
  return (
    <div className="hero__copy">
      <h1 className="hero__title" id="title">
        <span className="line line--desk">Talk to AI voice agents</span>
        <span className="line line--desk">in your browser</span>
        <span className="line line--mob">Talk to</span>
        <span className="line line--mob">AI voice agents</span>
        <span className="line line--mob">in your browser</span>
      </h1>
      <p className="hero__sub" id="sub">
        Lifelike agents for support, sales, and tech — they remember every call.
      </p>
      <div className="hero__actions" id="actions">
        <button type="button" className="btn btn--cream" onClick={onTryAgent}>
          Try agent now
        </button>
      </div>
    </div>
  );
}

function Silhouette() {
  return (
    <img
      className="stage__silhouette"
      id="silhouette"
      src="silhouette.png"
      width="900"
      height="1134"
      alt=""
    />
  );
}

function VoiceCard() {
  return (
    <article className="card card--agent" id="cardAgent">
      <h3>Talk naturally</h3>
      <ul className="feat-list">
        <li>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" y1="19" x2="12" y2="23" />
            <line x1="8" y1="23" x2="16" y2="23" />
          </svg>
          Voice conversations
        </li>
        <li>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M5 10v4M10 7v10M15 4v16M20 9v6" />
          </svg>
          Instant replies
        </li>
      </ul>
    </article>
  );
}

function MemoryCard() {
  return (
    <article className="card card--chat" id="cardChat">
      <h3>Never forgets</h3>
      <ul className="feat-list">
        <li>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
          Call memory
        </li>
        <li>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <path d="M14 2v6h6" />
          </svg>
          Knows your docs
        </li>
      </ul>
    </article>
  );
}

function AboutPanel() {
  return (
    <div className="hero__copy">
      <h1 className="about-title hero__title--in">About</h1>
      <p className="hero__sub hero__sub--in">
        Vocari is a voice call center in your browser — talk to AI agents that listen, answer, and remember.
      </p>
      <div className="about-panel">
        <div className="about-flow">
          <h2>How a call works</h2>
          <ol className="about-steps">
            <li>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                <line x1="12" y1="19" x2="12" y2="23" />
                <line x1="8" y1="23" x2="16" y2="23" />
              </svg>
              <div><b>You speak</b><span>Talk normally, hands-free, in any quiet room.</span></div>
            </li>
            <li>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M5 10v4M10 7v10M15 4v16M20 9v6" />
              </svg>
              <div><b>Groq hears it</b><span>Your voice becomes text in about a second.</span></div>
            </li>
            <li>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z" />
              </svg>
              <div><b>Gemini replies</b><span>It reads your past calls and documents, then writes an answer.</span></div>
            </li>
            <li>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 9v6h4l5 5V4L8 9H4z" />
                <path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12" />
              </svg>
              <div><b>Kokoro speaks</b><span>The answer is read aloud in a natural voice.</span></div>
            </li>
            <li>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
              <div><b>Memory saves it</b><span>The call is written down and summarized for next time.</span></div>
            </li>
          </ol>
        </div>
      </div>
      <div className="about-panel">
        <h2>Meet the voices</h2>
        <ul className="about-personas">
          <li>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 21s-8-5.36-8-11a4.55 4.55 0 0 1 8-2.83A4.55 4.55 0 0 1 20 10c0 5.64-8 11-8 11z" />
            </svg>
            <div><b>Support</b><span>Friendly help for everyday questions.</span></div>
          </li>
          <li>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 6l-6 6 6 6M16 6l6 6-6 6" />
            </svg>
            <div><b>Tech</b><span>Calm, exact answers for tricky problems.</span></div>
          </li>
          <li>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 8h12l1 12H5L6 8z" />
              <path d="M9 8V6a3 3 0 0 1 6 0v2" />
            </svg>
            <div><b>Sales</b><span>Warm walk-throughs of plans and prices.</span></div>
          </li>
          <li>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z" />
            </svg>
            <div><b>General</b><span>A good all-rounder for anything else.</span></div>
          </li>
        </ul>
      </div>
      <div className="about-panel">
        <h2>Calls are remembered</h2>
        <div className="mock">
          <p className="mock-user">Where is my order?</p>
          <p className="mock-agent">It arrives Thursday — anything else I can do?</p>
        </div>
        <p className="mock-cap">Every call ends as a short summary your agent re-reads next time.</p>
      </div>
      <div className="about-panel">
        <h2>Inside the box</h2>
        <ul className="about-rows">
          <li><b>React</b><span>The website you are looking at</span></li>
          <li><b>Pipecat</b><span>Connects voice, brain, and speech live</span></li>
          <li><b>Groq</b><span>Hears you and writes down words fast</span></li>
          <li><b>Gemini</b><span>Understands and writes each answer</span></li>
          <li><b>Kokoro</b><span>Gives the agent its voice</span></li>
          <li><b>ChromaDB</b><span>Finds answers in your documents</span></li>
          <li><b>SQLite</b><span>A tiny filing cabinet for calls</span></li>
        </ul>
        <h2 className="about-h2--gap">Good for</h2>
        <ul className="about-rows">
          <li><b>Support</b><span>Answers questions day and night</span></li>
          <li><b>Sales</b><span>Talks through plans and prices</span></li>
          <li><b>Tech help</b><span>Fixes problems step by step</span></li>
        </ul>
      </div>
    </div>
  );
}

export default function App({ onSignOut }) {
  const [active, setActive] = useState('home');
  const [personaId, setPersonaId] = useState(() => {
    try {
      return resolvePersonaId(new URLSearchParams(window.location.search).get('persona'));
    } catch {
      return 'general';
    }
  });
  const [resumeId, setResumeId] = useState(null);
  // LiveKit light/dark theme, toggled by the rail button in LivekitSection.
  // Lives here so the choice survives switching engines and back.
  const [theme, setTheme] = useState('light');
  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'light' ? 'dark' : 'light'));
  }, []);
  // Voice engine switch: 'livekit' renders the LiveKit UI full-screen;
  // switching back restores the section the user came from.
  const prevSectionRef = useRef('agent');
  const selectEngine = useCallback((id) => {
    if (id === 'livekit') {
      if (active !== 'livekit') prevSectionRef.current = active;
      setActive('livekit');
    } else if (active === 'livekit') {
      setActive(prevSectionRef.current || 'agent');
    }
  }, [active]);

  // Manual voice switch: always starts a fresh chat.
  const selectPersona = useCallback((id) => {
    const key = resolvePersonaId(id);
    setPersonaId(key);
    setResumeId(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('persona', key);
      window.history.replaceState(null, '', url);
    } catch {
      /* shareable link is best-effort */
    }
    setActive('agent');
  }, []);

  // Resume-driven persona sync: must NOT clear resumeId, or the Agent
  // section wipes the loaded transcript and opens a fresh chat instead.
  const syncPersona = useCallback((id) => {
    const key = resolvePersonaId(id);
    setPersonaId((prev) => (prev === key ? prev : key));
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('persona', key);
      window.history.replaceState(null, '', url);
    } catch {
      /* shareable link is best-effort */
    }
  }, []);

  const resumeSession = useCallback((id) => {
    setResumeId(id);
    setActive('agent');
  }, []);

  const showEq = active === 'home';

  useEffect(() => initHero(), [showEq]);

  // Home content remounts when switching back from a section, so re-run
  // its entrance each time the section changes (sky, waves, silhouette stay).
  useEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById('title')?.classList.add('hero__title--in');
    document.getElementById('sub')?.classList.add('hero__sub--in');
    document.getElementById('actions')?.classList.add('hero__actions--in');
    document.getElementById('cardAgent')?.classList.add('card--in-left');
    document.getElementById('cardChat')?.classList.add('card--in-right');
    document.getElementById('silhouette')?.classList.add('stage__silhouette--in');
  }, [active]);

  useEffect(() => {
    document.body.classList.toggle('page-scroll', active === 'about' || active === 'sessions' || active === 'agent' || active === 'personas');
    return () => document.body.classList.remove('page-scroll');
  }, [active]);

  const isHome = active === 'home';

  if (active === 'livekit') {
    return <LivekitSection theme={theme} onToggleTheme={toggleTheme} onBack={() => selectEngine('pipecat')} onSignOut={onSignOut} />;
  }

  return (
    <>
      <div className="sky" aria-hidden="true"></div>
      <div className="page">
        <Nav active={active} onSelect={setActive} />
        <EngineDock onSwitchEngine={() => selectEngine('livekit')} onSignOut={onSignOut} />
        {showEq && <Equalizer />}
        <main className="hero">
          {isHome ? <HeroCopy onTryAgent={() => { setResumeId(null); setActive('agent'); }} /> : active === 'sessions' ? <SessionsSection onResume={resumeSession} /> : active === 'agent' ? <AgentSection persona={getPersona(personaId)} onSelectPersona={selectPersona} onSyncPersona={syncPersona} contextId={resumeId} onClearContext={() => setResumeId(null)} onBrowseSessions={() => setActive('sessions')} /> : active === 'about' ? <AboutPanel /> : <PersonasSection onTry={selectPersona} />}
          <section className="stage" id="stage" aria-label="Voice assistant visual">
            {isHome && <Silhouette />}
            {isHome && <VoiceCard />}
            {isHome && <MemoryCard />}
          </section>
        </main>
      </div>
    </>
  );
}
