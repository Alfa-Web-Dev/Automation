# Backend tests

These run `backend/Code.gs` against a small pretend version of Google Sheets, Drive, sign-in and Gemini.
They need only Node.js (no installs):

    node tests/backend/backend.test.cjs

They cover sign-in checks, brand isolation, the content scan, AI quota and queueing, and the approval rules.
They do not prove that real Google services behave the same, so the first real run still matters.
