import { useEffect, useState } from "react";
import { listPersonas } from "./api-client.js";
import { PERSONAS as FALLBACK_PERSONAS } from "./personas.js";

const ICONS = {
  support:
    "M12 21s-8-5.36-8-11a4.55 4.55 0 0 1 8-2.83A4.55 4.55 0 0 1 20 10c0 5.64-8 11-8 11z",
  tech: "M8 6l-6 6 6 6M16 6l6 6-6 6",
  sales: "M6 8h12l1 12H5L6 8zM9 8V6a3 3 0 0 1 6 0v2",
  spark: "M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z",
};

export function PersonaIcon({ id }) {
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
      <path d={ICONS[id] || ICONS.spark} />
    </svg>
  );
}

function mapApiPersona(p) {
  return {
    id: p.id,
    name: p.display_name,
    blurb: p.description,
    topics: p.topics || [],
  };
}

export default function PersonasSection({ onTry }) {
  const [personas, setPersonas] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    listPersonas()
      .then((data) => {
        const rows = (data.personas || []).map(mapApiPersona);
        if (rows.length) setPersonas(rows);
        else setPersonas(FALLBACK_PERSONAS);
      })
      .catch(() => {
        setError("Using offline persona list — start the API for live data.");
        setPersonas(FALLBACK_PERSONAS);
      });
  }, []);

  if (!personas) {
    return (
      <div className="pers-wrap">
        <p className="pers-sub">Loading voices…</p>
      </div>
    );
  }

  return (
    <div className="pers-wrap">
      <p className="pers-kicker">Pick a voice</p>
      <h2 className="pers-title">Choose your agent</h2>
      <p className="pers-sub">Four real voices. Each one fits different topics.</p>
      {error && <p className="ac-error">{error}</p>}
      <div className="pers-grid">
        {personas.map((p, i) => (
          <article
            className="pers-card"
            style={{ animationDelay: `${0.2 + i * 0.12}s` }}
            key={p.id}
          >
            <span className="pers-icon">
              <PersonaIcon id={p.id} />
            </span>
            <h3 className="pers-name">{p.name}</h3>
            <p className="pers-blurb">{p.blurb}</p>
            <div className="pers-topics">
              {p.topics.map((t) => (
                <span className="pers-chip" key={t}>
                  {t}
                </span>
              ))}
            </div>
            <button
              type="button"
              className="btn btn--glass pers-try"
              onClick={() => onTry(p.id)}
            >
              Try Now
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}
