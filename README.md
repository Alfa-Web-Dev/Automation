# BrandPilot

One dashboard for all your brands, with approval-first marketing automation.

Planning document: see the BrandPilot architecture and roadmap doc shared in the Claude session.

## Rules this project follows

- Zero budget: free services and free tiers only. No automatic paid fallback.
- Nothing is published until you approve it, per platform.
- Every record belongs to one brand and never mixes with another brand's data.
- The app holds no secrets. API keys and tokens live only on the server side.

## Status

Built so far: app shell (PWA), brand manager, Google sign-in + Sheets backend + Drive library, AI Content Studio
(free quota controller), Approval Center, and Phase 6 automatic publishing (Facebook Pages first).

Analytics (More > Analytics): official numbers for published posts, refreshed every 6 hours; numbers a platform does not give show as n/a.

Full automatic chain (new Drive file -> drafts -> your approval -> publish): `docs/phase-7-autopilot.md`.

YouTube video uploads (from each brand's Drive folder): `docs/phase-6b-youtube-setup.md`.

Automatic publishing: approved posts are published by a 5-minute cloud job, with duplicate protection,
brand isolation, retries and an emergency stop. See `docs/phase-6-facebook-setup.md`.
Backend tests: `node tests/backend/backend.test.cjs`.

## Run on your PC

1. Install Node.js LTS.
2. In this folder run `npm install`, then `npm run dev`.
3. Open the address it prints.

## Get the Android APK

1. Open the **Actions** tab on GitHub and click the latest **Build Android APK** run.
2. Scroll to **Artifacts** and download `brandpilot-debug-apk`.
3. Unzip it, copy `app-debug.apk` to your phone and open it. Allow "Install unknown apps" if asked.
