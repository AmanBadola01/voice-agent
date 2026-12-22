/**
 * Frontend auth adapter (Phase 1 — no backend).
 * TODO(BACKEND): POST /api/auth/register, POST /api/auth/login, GET /api/auth/me, POST /api/auth/logout
 */

const SESSION_KEY = 'vocari.auth.session';
const REMEMBER_KEY = 'vocari.auth.remember';
const USERS_KEY = 'vocari.auth.users';

function storageForRemember(remember) {
  return remember ? window.localStorage : window.sessionStorage;
}

function readUsers() {
  try {
    const raw = window.localStorage.getItem(USERS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeUsers(users) {
  window.localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function readStoredSession() {
  try {
    const rememberRaw = window.localStorage.getItem(REMEMBER_KEY);
    if (rememberRaw) {
      const parsed = JSON.parse(rememberRaw);
      if (parsed?.email) return { data: parsed, storage: window.localStorage, remember: true };
    }
  } catch {
    /* ignore corrupt remember payload */
  }
  try {
    const sessionRaw = window.sessionStorage.getItem(SESSION_KEY);
    if (sessionRaw) {
      const parsed = JSON.parse(sessionRaw);
      if (parsed?.email) return { data: parsed, storage: window.sessionStorage, remember: false };
    }
  } catch {
    /* ignore */
  }
  return null;
}

function clearAllSessions() {
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
    window.localStorage.removeItem(SESSION_KEY);
    window.localStorage.removeItem(REMEMBER_KEY);
  } catch {
    /* private mode */
  }
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validateCredentials(trimmedEmail, pass) {
  if (!trimmedEmail || !pass) {
    return { ok: false, error: 'Enter your email and password.' };
  }
  if (!isValidEmail(trimmedEmail)) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  if (pass.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters.' };
  }
  return { ok: true };
}

function persistSession(trimmedEmail, displayName, remember) {
  const payload = {
    email: trimmedEmail,
    displayName: displayName || trimmedEmail.split('@')[0],
    signedInAt: new Date().toISOString(),
  };

  clearAllSessions();
  const store = storageForRemember(remember);
  const key = remember ? REMEMBER_KEY : SESSION_KEY;
  try {
    store.setItem(key, JSON.stringify(payload));
    if (remember) {
      window.sessionStorage.removeItem(SESSION_KEY);
    } else {
      window.localStorage.removeItem(REMEMBER_KEY);
    }
  } catch {
    return { ok: false, error: 'Could not save your session. Check browser storage settings.' };
  }
  return { ok: true, user: payload };
}

export const AuthAPI = {
  isAuthenticated() {
    return Boolean(readStoredSession()?.data?.email);
  },

  getAccountId() {
    const user = this.getUser();
    return user?.email ? user.email.trim().toLowerCase() : null;
  },

  getUser() {
    const stored = readStoredSession();
    if (!stored?.data) return null;
    return {
      email: stored.data.email,
      displayName: stored.data.displayName || stored.data.email,
    };
  },

  async signup(email, password, { displayName = '', remember = false } = {}) {
    const trimmedEmail = String(email || '').trim().toLowerCase();
    const pass = String(password || '');
    const creds = validateCredentials(trimmedEmail, pass);
    if (!creds.ok) return creds;

    const users = readUsers();
    if (users[trimmedEmail]) {
      return { ok: false, error: 'An account with this email already exists. Log in instead.' };
    }

    // TODO(BACKEND): POST /api/auth/register with { email, password, displayName }

    const name = String(displayName || '').trim() || trimmedEmail.split('@')[0];
    try {
      users[trimmedEmail] = {
        displayName: name,
        password: pass,
        createdAt: new Date().toISOString(),
      };
      writeUsers(users);
    } catch {
      return { ok: false, error: 'Could not create your account. Check browser storage settings.' };
    }

    return persistSession(trimmedEmail, name, remember);
  },

  async login(email, password, { remember = false } = {}) {
    const trimmedEmail = String(email || '').trim().toLowerCase();
    const pass = String(password || '');
    const creds = validateCredentials(trimmedEmail, pass);
    if (!creds.ok) return creds;

    const users = readUsers();
    const record = users[trimmedEmail];
    if (!record) {
      return { ok: false, error: 'No account found for this email. Sign up first.' };
    }
    if (record.password !== pass) {
      return { ok: false, error: 'Incorrect password. Try again.' };
    }

    // TODO(BACKEND): POST /api/auth/login with { email, password, remember }

    return persistSession(trimmedEmail, record.displayName, remember);
  },

  logout() {
    // TODO(BACKEND): POST /api/auth/logout (invalidate server session / refresh token)
    clearAllSessions();
  },
};
