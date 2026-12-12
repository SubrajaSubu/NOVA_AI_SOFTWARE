# Nova AI — Project Status

_Last updated: 2026-12-12_

## Phase: Unified NOVA AI with Software Factory — on branch `feature/software-factory`, all tests green

Decisions (2026-12-12): Supabase cloud free tier; build Web + Android + Windows; all 16 modules in order.
Frontend changed (2026-12-12): React + TypeScript + Vite replaces Flutter; Flutter/Dart removed and the app lives in `frontend/`. Android/Windows apps later via Capacitor/Electron (or a PWA).
Merged (2026-12-12): NOVA AI and the AI Software Factory are one product. NOVA's chat and voice are unchanged and can drive the factory; approvals are enforced by the API and bound to SHA-256 hashes. See README.md.

## Machine (desktop-g10414u)
| Item | Found | Notes |
|---|---|---|
| OS | Windows 11 Home 64-bit (26300) | Home edition: no Hyper-V manager; Docker Desktop needs WSL2 |
| CPU / GPU | i5-1135G7 / Intel Iris Xe | No NVIDIA GPU — local LLMs run on CPU only |
| RAM | 7.8 GB | Main constraint (Docker + Ollama + browser won't fit together comfortably) |
| Disk | C: 96 GB free, D: 281 GB free | Put SDKs and project data on D: |
| Git | 2.56.1 | OK |
| Python | 3.11 via `py` launcher | `python`/`pip` not on PATH → use `py -3.11 -m ...` |
| Node / npm | 24.19 / 12.0.2 | OK (needed for Playwright) |
| VS Code | 1.149 | OK |
| Flutter / Dart | not used | Removed from the product |
| Android SDK / Studio | missing | Required for Android builds |
| Visual Studio (C++) | missing | Only needed for Windows desktop builds |
| Docker | missing | Needed for the factory's code sandbox (until then generated code never runs) |
| WSL | no distro installed | Needed if Docker Desktop is installed |
| PostgreSQL / Redis / Ollama / Java | missing | See plan — not needed locally at the start |

## Key risks
- **RAM (7.8 GB):** run one heavy tool at a time (Docker sandbox, local LLMs).
- **Local AI:** Ollama on CPU with 8 GB RAM is limited to small models (~1–3B) and will be slow; Gemini is the main provider.
- **Gemini free tier:** Google may use free-tier prompts to improve its products — switch to the paid tier before handling real customer data.
- **iOS:** needs a Mac to build and an Apple Developer account (US$99/yr), which is more than the ₹5,000 budget → postponed.
- **Razorpay live mode:** needs KYC plus a public website with privacy, terms and refund pages; build and test in Test Mode first.
- **Scope:** 16 modules is several months of work for one developer. Build an MVP first, then add modules.
- **Tooling limit:** Claude's sandbox has no internet, so installs, builds and tests run on your Windows PowerShell; Claude writes the code and checks the results you send back.

## Windows notes
- Windows Application Control (Smart App Control) blocks the small `.exe` launchers pip creates inside `.venv\Scripts` (pip.exe, pytest.exe, uvicorn.exe, alembic.exe). `python.exe` itself is allowed.
- Always run tools as modules: `python -m pip`, `python -m pytest`, `python -m pip_audit`, `python -m uvicorn`, `python -m alembic`.
- Do not turn Smart App Control off to work around this; once off, Windows can only turn it back on with a reinstall.
