// Live session list backed by the memory API (no static rows).

import { getMetrics, getSession, getSummary, listSessions } from "./api-client.js";

export async function getSessions() {
  const { sessions } = await listSessions();
  return sessions || [];
}

export async function getSessionById(id) {
  if (!id) return null;
  try {
    const session = await getSession(id);
    const [summary, metrics] = await Promise.all([
      getSummary(id),
      getMetrics(id),
    ]);
    if (summary?.summary) session.summary = summary.summary;
    if (metrics?.metrics) {
      session.metrics =
        typeof metrics.metrics === "string"
          ? JSON.parse(metrics.metrics)
          : metrics.metrics;
    } else if (session.metrics && typeof session.metrics === "string") {
      try {
        session.metrics = JSON.parse(session.metrics);
      } catch {
        session.metrics = {};
      }
    }
    return session;
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

/** Optional display names keyed by persona id (filled from API elsewhere). */
export const PERSONA_NAMES = {
  support: "Customer Support",
  tech: "Technical Expert",
  sales: "Sales Assistant",
  general: "General Assistant",
};
