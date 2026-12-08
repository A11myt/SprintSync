# SprintSync – Hinweise für Claude

Next.js-15-App (App Router) mit Prisma/PostgreSQL und NextAuth v5. Überblick und Env-Variablen: siehe `README.md`.

## Konventionen

- Datenzugriff läuft über `src/lib/data.ts`; reine, testbare Logik gehört in eigene Module ohne DB-/Next-Imports (z. B. `src/lib/ids.ts`).
- Jede API-Route prüft die Session selbst (`auth()` bzw. `requireAdmin()`), auch wenn die Middleware schon schützt.
- PATCH-Payloads: `undefined`/fehlender Key = unverändert, `null` = Feld leeren. Clients müssen `null` senden, weil `JSON.stringify` `undefined` verwirft.
- Benutzerreferenzen in Tasks/Kommentaren sind Usernamen (Strings), keine FKs.

## Verify

So prüfst du Änderungen (ohne Datenbank möglich):

```bash
npm ci
npm run typecheck
npm test
AUTH_SECRET=dummy npm run build
```

Die Verdrahtung der API-Routen (Session, Rechte, Validierung, Fehler-Mapping) prüfen `src/app/api/__tests__/routes.test.ts` (Tasks inkl. Bulk-Planung, Bulk-Edit, Bulk-Archiv und Bulk-Wiederherstellen, Sprints, Kommentare, Notifications inkl. „einzeln gelesen“, Seiten, Ungelesen-Zähler und Fälligkeits-Erinnerungen, Kalender-Abo inkl. öffentlichem iCal-Feed) und `admin-routes.test.ts` (Epics, Users, Invites, Setup, Settings, Sync; mockt zusätzlich `@/lib/db`) mit gemockter Session/Datenschicht – neue Routen dort mit abdecken.

Nicht abgedeckt: Alles, was eine echte PostgreSQL-DB braucht (Prisma-Queries in `data.ts`, Login, UI-Flows). Dafür gibt es noch keine Test-DB/E2E-Setup – siehe `docs/ROADMAP.md`.
