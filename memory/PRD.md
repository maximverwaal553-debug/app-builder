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
- Phase 4 – App Store-klaar: DONE (2026-12-15)
  - Account verwijderen (Instellingen, password confirmation) → purges company, users, staff, departments, items, sign-offs, resets; background file records soft-deleted (storage has no delete API, objects become unreachable)
  - Wachtwoord vergeten: 6-digit code (bcrypt-hashed, 15 min, 5 attempts, 1 mail/min) via Emergent managed email (Resend); generic response never reveals if email exists; reset logs in directly
  - Wachtwoord wijzigen in Instellingen; password change/reset invalidates old sessions (token_version)
  - App icon, adaptive icon, splash (#284934), name "Horeca Checklijst", Dutch photo-permission text, ITSAppUsesNonExemptEncryption=false, buildNumber/versionCode; bundle id kept (Emergent-managed)
- Certificaat bij afronding: DONE (2026-12-15)
  - completed_at (last sign-off date) when 100%; staff page shows "Volledig opgeleid!" card + Certificaat button → A4 landscape PDF (expo-print) shared via share sheet (expo-sharing); web preview opens print dialog
  - Disappears when % drops below 100; "Opgeleid" badge on Personeel cards
- Phase 3 – Herinneringen, Logo op certificaat, Notities per taak: DONE (2026-12-15)
  - Reminders via Emergent-managed push relay (backend/push.py). Instellingen: on/off, Dagelijks/Wekelijks + weekday, time (30-min steps), device timezone; pre-permission sheet + Open Settings when blocked; device token registered on enable and every app open (user id from session)
  - Backend scheduler loop (every 60s) sends at chosen local time (30-min window), atomic slot claim prevents double sends; message "X medewerkers zijn nog niet volledig opgeleid – ga verder met de inwerklijsten"; skipped when no staff / all trained; tap opens /personeel; POST /api/reminders/test
  - Company logo upload/remove (Object Storage, PNG ≤600px) → shown on certificate PDF via inline data URI (GET /api/settings/logo/data-uri); fallback = previous design; account deletion soft-deletes logo file
  - Sign-off notes (max 300) per staff+task: PUT /api/staff/{id}/items/{item_id}/note; shown under item; unticking deletes sign-off+note (confirm when note exists); not on certificate

## Backlog
- Push needs: Publish → Deploy, then builds with APNs key + Google service-account JSON; Android also needs google-services.json from the user
- Cleanup script: backend/scripts/cleanup_test_accounts.py (keeps manager@dehaven.nl)
- P2: Push reminders, app icon/splash, export progress (PDF) per medewerker


## ⚠️ Data safety rule (incident 2026-12-16)
NEVER bulk-delete non-test accounts. An earlier version of backend/scripts/cleanup_test_accounts.py deleted every company except
manager@dehaven.nl and removed the user's own preview account(s); the data could not be recovered (no oplog/backup in preview MongoDB).
- The script now only targets test emails (ending @example.com, or test_* on example.com / horeca-test.nl / resend.dev), never
  protected or real addresses, never a company with any real user, and is DRY-RUN by default (`--apply` to delete).
- Test suites delete their own accounts in teardown (DELETE /api/account, fallback = remove exactly that test email).
  No broad session cleanup: pytest-xdist workers run in parallel and would delete each other's accounts.
- Always use test_*@example.com emails for test accounts.


## 2026-12-16: Standard tasks back + certificate rebuild + colour pass
- Registration seeds 12 standard tasks each for Keuken and Bediening (fully editable). POST /api/departments/{id}/items/standard adds only the missing standard tasks (case-insensitive, no duplicates); only for departments named Keuken/Bediening (DepartmentOut.has_standard).
- Buttons "Standaardtaken toevoegen": on the Checklijst card (empty Keuken/Bediening), in the department empty state and in the department header.
- Real account maximverwaal553@gmail.com: standard tasks added to its empty Keuken + Bediening (nothing else touched).
- Certificate: fixed 842×595 single page; the backend pre-fades the logo (Pillow, blended with white, JPEG) so there is no dependency on CSS opacity; standard emblem watermark (rosette + laurel + cloche) when there is no logo or the switch is off; official text; two signature spaces; footer "Gemaakt met Horeca Checklijst".
- Certificate sheet: Naam, Datum (native date picker; web text field), optional Naam leidinggevende, logo switch (disabled with "Logo toevoegen" link when there is no logo).
- Staff checklist: big green "Afvinken" pill + green checkbox outline; the empty state links to the standard tasks.
- Colour consistency: primary green on tabs (incl. NativeTabs iconColor/labelStyle), back buttons, header icons, the Overzicht top-right logout circle, switches (white thumb on web), toasts.
- Backlog: future dates are accepted in the web date field; show both name and date errors; align "Wijzigen" with the department badge; wrap long emails in Instellingen.


## 2026-12-16: WhatsApp delen, Meerdere leidinggevenden, Kleine punten (all earlier phases done)
- **WhatsApp:** after the certificate is made on native, a "Certificaat is klaar" step with "Delen via WhatsApp" and "Delen of opslaan".
  - Android build: react-native-share shareSingle sends the PDF straight to WhatsApp (or WhatsApp Business).
  - Not installed: Dutch toast, then the share sheet.
  - Expo Go / iOS: share sheet with the PDF (iOS cannot target one app).
- **Team:**
  - Roles owner/manager; the owner is also a leidinggevende.
  - 8-character uitnodigingscode per company; any member can see, copy and share it; only the owner can renew it or remove leidinggevenden (removed people get 401).
  - Join flow on the register screen; rate-limited wrong codes; migration made existing accounts owner.
  - Owner only: background/logo, delete the company. A leidinggevende can delete their own login.
  - Sign-offs store "Afgetekend door <naam>"; the certificate prefills "Naam leidinggevende".
  - Reminders: company setting, delivered to every leidinggevende's registered devices.
- **Kleine punten:** no future certificate date; name and date errors shown together; "Wijzigen" aligned; long email truncated.
- **Backlog:** a per-user reminder opt-out; transfer ownership.
- **Certificate redesign:**
  - The faded logo (8%) fills the whole page (object-fit cover); with no logo, a full-page lattice plus emblem.
  - Centred layout with "Onderdeel: <afdeling>" under the title.
  - New statement: "Hierbij verklaren wij dat [naam] bij [bedrijf] alle vaardigheden met succes heeft afgerond op [datum]."
  - Two signature boxes with faint name guides.
  - More than 16 skills switch to a centred flowing paragraph with adaptive font size.
  - Web: opens the certificate in a new tab with a print/PDF button (popup opened inside the tap; falls back to a full-size iframe).

## 2026-12-16: Verwijderde personen terugzetten (30 dagen)
- **Staff:** deleting is now a soft delete (deleted_at, deleted_by). Sign-offs, notes and dates are kept. Deleted staff are excluded from lists, progress, overview and reminders.
  - POST /api/staff/{id}/restore {department_id?} restores them. If their department no longer exists it returns 409 and the app asks for a department.
- **Leidinggevenden:** removing one is a soft remove (removed_at plus a token_version bump, so sessions end and login is refused).
  - POST /api/team/{id}/restore (owner only) brings them back; their old sessions stay invalid until they log in again.
  - Re-joining with a code under the same email in the same company restores the existing account.
- **GET /api/trash:** staff for every member; removed leidinggevenden only for the owner; includes days_left.
- **Purge:** purge_expired runs in the scheduler loop and deletes permanently after 30 days.
- **Not soft:** deleting your own login and deleting the company account remain immediate.
- **UI:** toast with "Ongedaan maken" (6 s) after deleting staff or removing a leidinggevende; "Recent verwijderd" card in Instellingen with days left and "Terugzetten".

## 2026-12-16: Plan + medewerkerslimiet (payments NOT connected yet; user chose to wait for RevenueCat)
- **Plans:** Company.plan is free (39 active staff), plan75 (74) or unlimited. Only active staff count (soft-deleted ones don't).
  - POST /api/staff and staff restore return 402 at the limit.
  - Companies already over the limit keep all staff but can't add more.
- **GET /api/plan:** plan, label, limit, active_staff, can_purchase (owner only) and the products available for an upgrade.
  - plan75 €10 and unlimited €15 from the free plan; upgrade_unlimited €5 from plan75.
- **POST /api/plan/verify** (owner): server-side verification hook. verify_purchases_with_provider currently returns 501 "komt binnenkort beschikbaar". It only ever raises the plan, via set_company_plan.
- **Admin script:** scripts/set_plan.py --email X --plan free|plan75|unlimited [--apply]; dry run by default.
- **Frontend:**
  - src/purchases.ts is the single purchase service (PURCHASES_AVAILABLE=false, so no fake success).
  - PlanCard in Instellingen; LimitSheetProvider (global) with "Plan upgraden" / "Medewerkers opschonen", shown on a 402 when adding or restoring staff.
- **Later (RevenueCat):**
  - Use app user id = company id and non-consumable products plan75, unlimited, upgrade_unlimited.
  - Implement verify_purchases_with_provider (RevenueCat REST GET /subscribers/{company_id}) and set PURCHASES_AVAILABLE=true.
- **Course correction:**
  - Every leidinggevende can start an upgrade (can_purchase is always true; /plan/verify is open to any member). The plan belongs to the company.
  - Hoofdgebruiker overdragen: POST /api/team/{id}/make-owner {password}. Owner only, needs the password, uses a company owner_lock and a conditional promote-then-demote with rollback, so there is always exactly one Eigenaar.
  - UI: a crown button per leidinggevende in TeamCard opens a sheet with a password field. Instellingen refreshes /auth/me on focus, so role changes show up right away.
- **Rights:**
  - Owner only: tasks, departments and department notes, standard tasks, logo/background, invite code, leidinggevenden, ownership transfer, deleting the company.
  - Staff management (add/edit/delete/restore staff) is owner only unless the owner turns on "Leidinggevenden mogen medewerkers beheren" (PUT /api/settings/staff-permission, Company.managers_manage_staff, default off).
  - The backend returns 403 with a Dutch message. src/rights.ts useRights() hides controls and shows owner-only notes.
- **Text polish:** T uses textBreakStrategy simple and no hyphenation; button labels shrink and centre; emails are truncated at the end.
- **Code review:** bcrypt calls run in a threadpool; the reset-email task is kept in BACKGROUND_TASKS; the owner_lock expires after 60 s.

## 2026-12-18: App Store readiness
- **Public pages:** /api/privacy (Dutch privacy policy) and /api/support (contact maximverwaal553@gmail.com), in backend/legal.py.
- **Links:** "Privacybeleid" and "Hulp & contact" (mailto) in Instellingen; privacy link on the register screen. URLs are built from EXPO_PUBLIC_BACKEND_URL in src/links.ts.
- **Plans:** prices and buy buttons are hidden while PURCHASES_AVAILABLE=false; the limit sheet says "Meer medewerkers toevoegen komt binnenkort beschikbaar". The limit is still enforced.
- **app.json:** photo permission text "Kies een foto of logo van je zaak"; ios.supportsTablet=false.
