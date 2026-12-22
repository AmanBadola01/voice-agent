// Frontend copy of backend/app/personas.py (ids, names, descriptions,
// topics). No GET /api/personas endpoint exists, so the Personas page
// renders from here. If the backend adds or edits a persona, update this
// file too. Never put system prompts in this file.
export const PERSONAS = [
  {
    id: "support",
    name: "Customer Support",
    blurb: "Calm, patient, fix-first help for account and billing issues.",
    topics: ["billing", "refunds", "account access", "plans", "receipts"],
  },
  {
    id: "tech",
    name: "Technical Expert",
    blurb: "Precise, step-by-step IT and product troubleshooting.",
    topics: ["VPN", "setup", "errors", "integrations", "device settings"],
  },
  {
    id: "sales",
    name: "Sales Assistant",
    blurb: "Warm, helpful guidance on plans, pricing, and demos.",
    topics: ["plans", "pricing", "features", "trials", "scheduling a demo"],
  },
  {
    id: "general",
    name: "General Assistant",
    blurb: "Balanced everyday helper for notes, Q and A, and light tasks.",
    topics: ["general questions", "summaries", "reminders", "quick research"],
  },
];

export const PERSONA_IDS = PERSONAS.map((p) => p.id);

export const DEFAULT_PERSONA_ID = "general";

export function resolvePersonaId(id) {
  const key = String(id || DEFAULT_PERSONA_ID)
    .trim()
    .toLowerCase();
  return PERSONA_IDS.includes(key) ? key : DEFAULT_PERSONA_ID;
}

export function getPersona(id) {
  const key = resolvePersonaId(id);
  return PERSONAS.find((p) => p.id === key);
}
