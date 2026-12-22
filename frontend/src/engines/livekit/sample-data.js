// Sample content for the LiveKit UI preview. No backend is wired yet:
// TODO(BACKEND): replace with LiveKit room history + token_server.py token
// fetch, and drive suggestions/threads from real sessions.

export const AGENT_NAME = "Vocari";

export const SUGGESTIONS = [
  "Summarise my week",
  "Draft a reply to Northwind",
  "What did agents finish today?",
];

export const PREVIEW_REPLY =
  "This is a UI preview — the LiveKit voice backend isn't connected yet, so I can't answer for real. Once it's wired up, I'll reply here with voice.";

export const VOICE_SAMPLE = {
  finalText: "Ask Legal",
  interimText: "to finish the vendor review by three, and move my Thursday vendor call.",
  heardNote: "Steps appear here as you talk.",
};

// TODO(BACKEND): replace with real sessions from the memory API.
export const PAST_SESSIONS = [];

export const CONVERSATIONS = [];
