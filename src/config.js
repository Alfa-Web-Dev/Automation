// Connection settings. Neither value is secret.
// Leave both empty to run in local mode (brands saved on this device only).
// Fill both in to use Google sign-in and the Google Sheets backend.
// See docs/phase-3-google-setup.md.
export const CONFIG = {
  backendUrl: '', // the Apps Script web app address, ends with /exec
  googleClientId: '', // the OAuth client ID, ends with .apps.googleusercontent.com
};
