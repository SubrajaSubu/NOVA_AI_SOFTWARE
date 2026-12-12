# Nova AI — Tasks

## Phase 0 — Setup
- [x] Inspect Windows environment
- [x] Create D:\Nova-AI
- [x] Approve architecture: Supabase cloud; Web + Android + Windows; all 16 modules in order
- [~] ~~Install Flutter SDK~~ — dropped: Flutter removed 2026-12-12
- [ ] Install Android Studio + SDK (optional at first; web target needs none)
- [ ] Create free Supabase project (Postgres + pgvector + Auth)
- [ ] Get Gemini API key (store in .env only)
- [ ] git init + private GitHub repo

## Foundation (in progress)
- [x] Backend skeleton: config, security headers, request id, error handler
- [x] Supabase JWT verification (JWKS + legacy HS256)
- [x] Tenancy models + migration 0001 (users, orgs, memberships, audit_logs, RLS on)
- [x] Org API with RBAC + audit log
- [x] pytest suite: auth negatives, cross-tenant read/write
- [x] Backend tests run on Windows (user reported OK; output not yet reviewed)

## Module 1 — Landing page + app shell
- [x] 2026-12-12: frontend switched from Flutter to React + TypeScript + Vite; Flutter later removed and the React app moved to `frontend/`
- [x] React landing page: clickable feature cards → `/features/:slug` detail pages, pricing, FAQ, light/dark theme, 404; 7 Vitest tests
- [x] Sign-up / log-in buttons on landing, nav and plan cards

## Module 2–5 — Auth, AI chat, voice (2026-12-12, React)
- [x] Login, sign-up (password strength), forgot password; Supabase auth with local demo fallback
- [x] Protected `/app` with sidebar shell, dashboard, spoken greeting after login
- [x] Chat: streaming replies, Markdown, history, copy, read aloud, retry, stop, model picker, dictation
- [x] Ask documents: attach PDF/image/text (≤ 8 MB) sent inline to Gemini
- [x] Voice mode: full-screen HUD, 3D Nova core reacting to mic level, hands-free loop
- [x] Backend `POST /v1/chat` (SSE, Gemini, per-user rate limit) + `GET /v1/chat/models`; 15 tests
- [x] Usage page (per browser), settings (voice, greeting, theme, model, clear data), agents/teams waitlist pages
- [ ] Store chats and usage in Postgres (now localStorage) — needs Supabase project
- [ ] Real document library with pgvector search (now per-message attachments)
- [x] Agents: replaced by the Software Factory agent team (see below)
- [ ] Team workspaces, Razorpay billing

## Unified NOVA AI + Software Factory (2026-12-12, branch `feature/software-factory`)
- [x] Backend factory: models + migration 0002 (RLS on Postgres), 9 SHA-256-bound gates enforced by the API, owner/admin approvals, audit log
- [x] LangGraph pipeline with 17 agents; Claude / Gemini / OpenAI / local / offline providers; token + cost tracking
- [x] Job worker, generated-file validation, fixed command list, Docker sandbox executor (disabled until Docker is installed)
- [x] Imported the 2 starter projects (idempotent, hashes preserved)
- [x] Factory pages in NOVA's sidebar (Tailwind v4, no preflight), agents monitor, approval dialog
- [x] NOVA chat/voice commands for the factory; approvals still need a click
- [x] Flutter removed; React app in `frontend/`
- [x] Tests: backend pytest (51), frontend Vitest (23), Playwright walkthrough (21 checks)
- [ ] Install Docker Desktop (WSL2) and try `FACTORY_EXECUTION_MODE=docker`
- [ ] Add ANTHROPIC_API_KEY (or another provider) to leave offline template mode
- [ ] Merge `feature/software-factory` into the main branch after your review

## Phase 1 — Modules
- [ ] Backend skeleton: FastAPI, config, health check, pytest
- [ ] DB schema + migrations (Alembic): users, orgs, roles, conversations, messages, usage, audit
- [ ] Auth: Supabase JWT verification, RBAC, tenant isolation (+ Postgres RLS)
- [ ] AI gateway: provider interface, Gemini adapter, Ollama adapter stub
- [ ] Chat with history + usage tracking/limits
- [ ] Document upload + PDF Q&A (pgvector)
- [ ] Razorpay billing in Test Mode with signed webhooks
- [ ] Security + cross-tenant tests, Playwright E2E

## Phase 2 — Later
- [ ] Voice assistant
- [x] AI agents with approval gates (Software Factory, 2026-12-12)
- [ ] Admin dashboard, notifications, support
- [ ] Docker, CI/CD, staging deploy (with your approval)
- [ ] Windows desktop build, iOS (needs Mac + Apple account)
- [ ] Launch materials, legal pages, marketing
