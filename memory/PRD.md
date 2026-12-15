# Horeca Checklijst – PRD

## Original problem statement
Expo mobile app (FastAPI + MongoDB + Expo/React Native), Dutch UI. A horeca manager tracks staff training progress for Keuken and Bediening using a sign-off checklist of skills. Only the manager logs in (email + password); staff are names. Multi-company with strict data isolation. Phases: 1 MVP, 2 Checklist aanpassen, 3 Pushmeldingen, 4 Afwerking & App Store-klaar.

## Architecture
- Backend: FastAPI `/app/backend/server.py`, JWT (PyJWT, HS256, 30 days, `JWT_SECRET` in backend .env), bcrypt hashes. Collections: companies, users, checklist_items (per company, seeded), staff, signoffs (unique company+staff+item). Every query filtered by the token's company_id.
- Endpoints: auth (register/login/me); departments CRUD (/api/departments, /{id}); items (/api/departments/{id}/items GET/POST, PUT /order, PATCH/DELETE /api/items/{id}); staff (GET/POST, GET/PATCH/DELETE /{id}, PUT /{id}/items/{item_id}); /api/overview; /api/settings, POST/DELETE /api/settings/background, GET /api/files/{path}?auth=.
- Storage: backend/storage.py (Emergent Object Storage, EMERGENT_STORAGE_KEY), files collection with company_id ownership.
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
- Phase 2 – Checklist & afdelingen aanpassen: DONE (2026-12-15)
  - New companies start with EMPTY checklists; default departments Keuken + Bediening (renameable/deletable). Existing companies migrated on startup (string departments → department docs, items kept)
  - Checklijst tab: department list (item/staff counts), add department (name + icon); department screen: rename/icon, note (uitleg), add/edit/delete/reorder (up/down) tasks, empty state "Nog geen taken – voeg je eerste taak toe"
  - Deleting a task removes its sign-offs; progress recomputed from current items
  - Department delete blocked (409 + explanatory sheet) while staff are assigned; staff can be moved via "Afdeling wijzigen" on staff detail
  - Dynamic departments everywhere: add-staff picker, Personeel filter chips/sections, Overzicht cards, staff detail checklist + note
  - Instellingen tab: company info, own background photo (Emergent Object Storage, compressed on device, light veil for readability, remove → default), logout
- Phase 3 – Pushmeldingen (reminders): NOT STARTED
- Phase 4 – Afwerking & App Store-klaar (icon/splash, settings, account incl. account deletion): NOT STARTED

## Backlog
- P1: Account deletion + password reset (needed for App Store)
- P2: Push reminders, app icon/splash, export progress (PDF) per medewerker
