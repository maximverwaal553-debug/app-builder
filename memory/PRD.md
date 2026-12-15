# Horeca Checklijst – PRD

## Original problem statement
Expo mobile app (FastAPI + MongoDB + Expo/React Native), Dutch UI. A horeca manager tracks staff training progress for Keuken and Bediening using a sign-off checklist of skills. Only the manager logs in (email + password); staff are names. Multi-company with strict data isolation. Phases: 1 MVP, 2 Checklist aanpassen, 3 Pushmeldingen, 4 Afwerking & App Store-klaar.

## Architecture
- Backend: FastAPI `/app/backend/server.py`, JWT (PyJWT, HS256, 30 days, `JWT_SECRET` in backend .env), bcrypt hashes. Collections: companies, users, checklist_items (per company, seeded), staff, signoffs (unique company+staff+item). Every query filtered by the token's company_id.
- Endpoints: POST /api/auth/register, POST /api/auth/login, GET /api/auth/me, GET /api/checklist, GET/POST /api/staff, GET/DELETE /api/staff/{id}, PUT /api/staff/{id}/items/{item_id} {checked}, GET /api/overview.
- Frontend: expo-router. `/login`, `/register`, `(tabs)` Overzicht + Personeel (NativeTabs on iOS 26+, JS Tabs otherwise), `/staff/[id]` checklist. Token in secure storage (`auth_token`). React Query, toasts, bottom-sheet modals (no Alerts). Plus Jakarta Sans, Lucide icons.

## Personas
- Owner/manager of a horeca business (only user). Staff = names, not users.

## Phases & status
- Phase 1 – MVP: DONE (2026-12-15)
  - Register (company name, email, password) / login / logout
  - Seeded standard checklist per company: 12 Keuken + 12 Bediening items (Dutch)
  - Staff list: add (name + afdeling), search, filter chips Alle/Keuken/Bediening, sections, progress bar + %, delete with confirmation
  - Staff detail: department checklist, tap to tick/untick, sign-off date/time + who, live progress
  - Overview: total staff, overall %, per-department staff count, %, fully-trained count
- Phase 2 – Checklist aanpassen (add/edit/delete/reorder items per department): NOT STARTED
- Phase 3 – Pushmeldingen (reminders): NOT STARTED
- Phase 4 – Afwerking & App Store-klaar (icon/splash, settings, account incl. account deletion): NOT STARTED

## Backlog
- P1: Phase 2 checklist editor
- P1: Account deletion + password reset (needed for App Store)
- P2: Push reminders, app icon/splash, export progress (PDF) per medewerker
