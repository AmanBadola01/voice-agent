import { apiUrl } from "./config.js";
import { AuthAPI } from "./auth.js";

function vocariUserHeaders() {
  const id = AuthAPI.getAccountId();
  return id ? { "X-Vocari-User": id } : {};
}

async function request(path, init = {}) {
  const headers = {
    ...vocariUserHeaders(),
    ...(init.headers || {}),
  };
  const res = await fetch(apiUrl(path), { ...init, headers });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    try {
      const body = await res.json();
      err.detail = body.detail || body;
    } catch {
      /* ignore */
    }
    throw err;
  }
  if (res.status === 204) return null;
  return res.json();
}

export function health() {
  return request("/api/health");
}

export function listSessions(limit = 50) {
  return request(`/api/sessions?limit=${encodeURIComponent(limit)}`);
}

export function getSession(id, after = null) {
  // Phase 5: `after` fetches only turns newer than that id (poll deltas).
  const suffix =
    after === null || after === undefined ? "" : `?after=${encodeURIComponent(after)}`;
  return request(`/api/sessions/${encodeURIComponent(id)}${suffix}`);
}

export async function getSummary(id) {
  try {
    return await request(`/api/sessions/${encodeURIComponent(id)}/summary`);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

export async function getMetrics(id) {
  try {
    return await request(`/api/sessions/${encodeURIComponent(id)}/metrics`);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

export function listPersonas() {
  return request("/api/personas");
}

export function listDocuments() {
  return request("/api/documents");
}

export function uploadDocument(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl("/api/documents"));
    const userHeaders = vocariUserHeaders();
    for (const [key, value] of Object.entries(userHeaders)) {
      xhr.setRequestHeader(key, value);
    }
    xhr.upload.onprogress = (ev) => {
      if (onProgress && ev.lengthComputable) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch (e) {
          reject(e);
        }
      } else {
        const err = new Error(`HTTP ${xhr.status}`);
        err.status = xhr.status;
        reject(err);
      }
    };
    xhr.onerror = () => reject(new Error("upload failed"));
    const form = new FormData();
    form.append("file", file, file.name);
    xhr.send(form);
  });
}

export function deleteDocument(name) {
  return request(`/api/documents/${encodeURIComponent(name)}`, {
    method: "DELETE",
  });
}

/** Map API turn rows to AgentConsole transcript shape. */
export function mapApiTurns(turns) {
  return (turns || []).map((t) => ({
    id: t.id,
    speaker: t.speaker === "assistant" ? "agent" : "user",
    kind: t.speaker === "assistant" ? "reply" : "typed",
    text: t.text || "",
  }));
}

export function mapApiDocuments(rows) {
  return (rows || []).map((d, i) => ({
    id: `doc-${d.file}-${i}`,
    name: d.file,
    size: "",
    chunks: d.chunks ?? 0,
  }));
}
