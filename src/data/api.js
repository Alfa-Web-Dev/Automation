import { CONFIG } from '../config.js';
import { getSession, signOut, trySilentSignIn } from '../auth.js';

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// Every call to the Google backend goes through here. The Google sign-in token is sent
// with each request; the backend checks it. No keys or secrets exist in this app.
export async function callApi(action, payload = {}) {
  let session = getSession();
  if (!session && (await trySilentSignIn())) session = getSession();
  if (!session) throw new ApiError('auth', 'Sign in with Google to continue.');

  let res;
  try {
    // text/plain keeps this a "simple" request, so the browser does not need a preflight.
    res = await fetch(CONFIG.backendUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: session.token, action, payload }),
    });
  } catch {
    throw new ApiError('network', 'Cannot reach the server. Check your internet connection and try again.');
  }

  let json;
  try {
    json = await res.json();
  } catch {
    throw new ApiError('server', 'The server sent an unexpected reply. Try again in a moment.');
  }
  if (!json.ok) {
    const { code, message } = json.error || {};
    if (code === 'auth' || code === 'forbidden') signOut(message);
    throw new ApiError(code || 'server', message || 'Something went wrong. Try again.');
  }
  return json.data;
}
