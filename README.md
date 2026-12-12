# NOVA AI

One product: NOVA, a chat and voice assistant, with a built-in **AI Software Factory** that NOVA controls. You
describe an app, a 17-agent team plans, designs, prototypes, builds, reviews, tests and packages it, and nothing
moves past a gate without your approval.

| Part | Stack | Folder |
|---|---|---|
| Web app | React 19, TypeScript, Vite, Tailwind CSS v4 (factory pages only) | `frontend/` |
| API | Python 3.11, FastAPI, SQLAlchemy 2, Alembic, LangGraph | `backend/` |
| Database | PostgreSQL (Supabase) in production with row-level security; SQLite for local development | |
| Sign-in | Supabase Auth; a local demo sign-in for development | |
| Tests | pytest, Vitest + Testing Library, Playwright | |
| Code sandbox | Docker (optional; off until you install it) | |

Flutter/Dart was removed. It is still in git history before commit `39fba84`.

## Run it on Windows (PowerShell)

```powershell
# 1. API (first time: create the venv and install)
cd D:\Nova-AI\backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env          # then edit .env (all keys optional for local use)
python -m alembic upgrade head
python -m uvicorn app.main:app --reload --port 8000

# 2. Web app (second window)
cd D:\Nova-AI\frontend
npm install
npm run dev                          # http://localhost:5173
```

With no keys set, everything still runs. Chat answers simple things offline in **demo mode**. The factory uses
**offline template mode**, labelled on every factory page: the output is generic but the whole workflow and
every approval gate work.

Run tools as `python -m ...` (pip, pytest, uvicorn, alembic). Smart App Control blocks the small `.exe` launchers
in `.venv\Scripts`; leave Smart App Control on.

If ports 8000/5173 are taken by something else:
```powershell
python -m uvicorn app.main:app --port 8010                       # in backend
$env:NOVA_API_TARGET = "http://localhost:8010"; npx vite --port 5180   # in frontend
```

## Using NOVA with the factory

The sidebar has **Software Factory**, **Projects** and **Agents** next to Chat and Voice mode. You can also ask NOVA
in chat or by voice:

| Say or type | What happens |
|---|---|
| "Build me an app for clinic appointment booking with SMS reminders" | Creates the project; the Project Manager and Business Analyst start |
| "List my projects", "What's the status of HRMS?" | Answers in chat |
| "What needs my approval?" | Lists the open gates |
| "Open the HRMS prototype" | Opens that page |
| "Approve the requirements for HRMS" | Opens the review dialog. **You still tick the box and click**: NOVA cannot approve for you |
| "Start development", "Run the tests", "Prepare the delivery" | Runs only if the matching gates are approved |

Anything else is normal NOVA chat, unchanged.

### Approval gates
Requirements, architecture, prototype, production code, dependency installation, test execution, bug fixes,
delivery and deployment. The API enforces each gate, not just the buttons.

- Only an organization **owner or admin** can decide.
- A decision is bound to the exact artifact version and its **SHA-256**. If the artifact changes, the old approval
  stops counting.
- Every action is written to the audit log.
- NOVA never deploys anything itself. "Deployment authorization" records your go-ahead for your own target
  environment.

### AI providers
The factory uses the first provider that has credentials, in this order: Claude (`ANTHROPIC_API_KEY`, model
`claude-opus-5-5`), Gemini (`GEMINI_API_KEY`), OpenAI (`OPENAI_API_KEY`), a local OpenAI-compatible server
(`LOCAL_LLM_BASE_URL`, e.g. Ollama), and finally offline templates. Tokens and cost per agent, model and project
are on the **Agents** page. Keys stay on the server and are never sent to the browser.

### Running generated code
It never runs by default (`FACTORY_EXECUTION_MODE=disabled`). The QA page then says the tests were **not run**;
it never reports them as passed. To run tests:

1. Install Docker Desktop (needs WSL2 on Windows Home).
2. Set `FACTORY_EXECUTION_MODE=docker` in `backend\.env`.
3. Approve **Install dependencies** and **Run tests** for the current source version.

Each step runs in a throw-away container: read-only root, all capabilities dropped, no network except the approved
install step. The commands are a fixed list; agents cannot run shell commands.

## Tests

```powershell
cd D:\Nova-AI\backend;  python -m pytest -q          # API, tenancy, chat, factory, import
cd D:\Nova-AI\frontend; npm test                     # run from D:\ (capital D)
cd D:\Nova-AI\frontend; npm run build; npm run lint
```

For the browser walkthrough, start both servers, then run Playwright from `D:\Playwright\playwright-project`.
It covers sign-up, chat, voice page, factory dashboard, creating a project from chat, the approval dialog, every
project tab and the agents page.

## Importing the old starter projects
Projects from the separate "AI Software Factory starter" were imported once. It is safe to repeat: ids are fixed
and hashes are preserved, so existing approvals stay valid.
```powershell
cd D:\Nova-AI\backend
python -m app.factory.import_starter --source D:\ai-software-factory-starter\ai-software-factory-starter --email you@example.com
```

## Layout
- `backend/app/api/` — health, orgs, chat (NOVA's Gemini chat)
- `backend/app/factory/`
  - `api.py`: `/v1/factory`
  - `pipeline.py`: LangGraph stages
  - `agents/`: the 17 agents
  - `worker.py`: job queue
  - `executor.py`: sandbox
  - `workspace.py`: generated files
  - `assistant.py`: NOVA commands
- `backend/app/ai/` — provider adapters and pricing
- `backend/alembic/versions/` — `0001` tenancy, `0002` factory
- `frontend/src/app/` — NOVA shell, chat, voice, settings
- `frontend/src/factory/` — factory pages, approval dialog, prototype viewer
- `factory-workspaces/` — generated projects (git-ignored)

See `TASKS.md` and `PROJECT_STATUS.md` for progress.
