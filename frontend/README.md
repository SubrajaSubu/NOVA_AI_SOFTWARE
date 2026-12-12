# Nova AI — web frontend (React)

React 19 + TypeScript + Vite, with Tailwind CSS v4 for the Software Factory pages. The earlier Flutter
frontend was removed (it remains in git history before the unified-product merge).

## Run it
```powershell
cd D:\Nova-AI\frontend
npm install
npm run dev          # http://localhost:5173
```
With no `.env`, the app runs in **demo mode**: sign-up/login and chats are stored only in this browser,
and Nova answers simple things (greetings, time, date) offline.

### Turn on real login + real AI
1. Create a free Supabase project. Copy `.env.example` to `.env` and fill in `VITE_SUPABASE_URL`
   and `VITE_SUPABASE_PUBLISHABLE_KEY` (Project Settings → API).
2. In `../backend/.env` set `SUPABASE_URL` and `GEMINI_API_KEY`, then start the API:
   `python -m uvicorn app.main:app --reload --port 8000` (from `backend`, venv active).
3. Restart `npm run dev`. Chat requests go to `/api/v1/chat`, which Vite forwards to the backend.

## Commands
| Command | What it does |
|---|---|
| `npm run dev` | Dev server (`/api` → FastAPI on :8000; set `NOVA_API_TARGET` to use another port) |
| `npm test` | Tests (Vitest + Testing Library). Run from `D:\…` — a lowercase `d:\` path confuses Vitest on Windows |
| `npm run build` | Type-check and build to `dist/` |
| `npm run lint` | Lint with oxlint |

## Layout
- `src/pages/` — landing, feature pages, `auth/` (login, sign-up)
- `src/app/` — signed-in app: shell, dashboard + greeting, chat, voice mode, usage, settings, coming-soon pages
- `src/factory/` — Software Factory (lazy-loaded under `/app/factory`, plus `/app/agents`): dashboard, create project,
  projects, project tabs (requirements → deployment), approval dialog bound to the artifact SHA-256, prototype viewer.
  Styled with Tailwind v4 utilities mapped to NOVA's theme variables (no preflight, so existing pages are untouched).
  `assistant.ts` lets NOVA chat/voice run factory commands; anything else stays normal chat.
- `src/components/orb/` — the 3D holographic Nova core (three.js, lazy-loaded; CSS fallback without WebGL)
- `src/auth/` — Supabase auth, with a local demo fallback
- `src/workspace/` — conversations, settings, usage (per user, in localStorage for now) and `ask()`
- `src/lib/` — API client (SSE streaming), voice (Web Speech API), file attachments, demo replies

## Browser support
Voice input needs Chrome or Edge (Web Speech API). Spoken replies work in all modern browsers.
