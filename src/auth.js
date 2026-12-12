import { CONFIG } from './config.js';

const TOKEN_KEY = 'brandpilot.idtoken';
const listeners = new Set();
let message = '';
let gisReady = null;

export const cloudEnabled = () => Boolean(CONFIG.backendUrl && CONFIG.googleClientId);

function decode(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')));
  } catch {
    return null;
  }
}

// Returns { token, email } while the Google sign-in is still valid, otherwise null.
export function getSession() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const p = token && decode(token);
    if (!p || !p.exp || p.exp * 1000 < Date.now() + 30000) return null;
    return { token, email: p.email || '' };
  } catch {
    return null;
  }
}

const notify = () => listeners.forEach((fn) => fn());

export function onAuthChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const getAuthMessage = () => message;

function setToken(token) {
  message = '';
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* storage blocked: you will be asked to sign in again next time */
  }
  notify();
}

// reason is shown on the sign-in screen, for example "wrong account".
export function signOut(reason = '') {
  message = reason;
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* nothing to remove */
  }
  try {
    window.google?.accounts?.id?.disableAutoSelect?.();
  } catch {
    /* ignore */
  }
  notify();
}

function loadGis() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load Google sign-in. Check your internet connection.'));
    document.head.appendChild(s);
  });
}

async function initGis() {
  if (!gisReady) {
    gisReady = loadGis().then(() => {
      window.google.accounts.id.initialize({
        client_id: CONFIG.googleClientId,
        callback: (resp) => resp?.credential && setToken(resp.credential),
        auto_select: true,
        use_fedcm_for_prompt: true,
      });
    });
    gisReady.catch(() => {
      gisReady = null;
    });
  }
  return gisReady;
}

export async function renderSignInButton(el) {
  await initGis();
  window.google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with' });
}

// Tries to get a fresh sign-in without a tap. Resolves true if it worked.
export async function trySilentSignIn(timeoutMs = 4000) {
  try {
    await initGis();
  } catch {
    return false;
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      off();
      resolve(ok);
    };
    const off = onAuthChange(() => getSession() && finish(true));
    try {
      window.google.accounts.id.prompt();
    } catch {
      /* the timeout below ends the wait */
    }
    setTimeout(() => finish(Boolean(getSession())), timeoutMs);
  });
}
