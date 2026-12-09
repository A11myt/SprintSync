# SprintSync

Schlankes, selbst gehostetes Sprint-Board für kleine Teams – mit Zwei-Wege-Sync zu einem Obsidian-Vault.

## Features

- **Dashboard** mit aktivem Sprint, Fortschritt, **Burndown** (Story Points pro Tag + Ideallinie) und eigenen Aufgaben
- **Board** (Kanban: backlog → todo → in-progress → review → done)
- **Filter** in Board und Backlog nach Epic, Priorität, Tag und Assignee (merkt sich die letzte Auswahl); Tags erscheinen als Chips auf Karten/Zeilen, Klick auf einen Chip filtert danach. Assignee-Filter mit „Me“ (immer der angemeldete User), „Unassigned“ und jeder Person; Klick auf `@name` auf Karte/Zeile filtert nach dieser Person, erneuter Klick hebt das auf
- **Backlog**, **Sprints** (planen, aktivieren, abschließen, geplante Sprints löschen) und **Epics**
  - Sprint-Planung direkt im Backlog: Spalte „Sprint“ weist einen Task per Auswahl einem aktiven/geplanten Sprint zu (Status bleibt `backlog`, wie im Task-Dialog); Filter „Sprint“ (alle / ohne Sprint / ein Sprint) zeigt für den gewählten Sprint den Planungshinweis „Planned X pts · Ø Y pts“ (alle Tasks des Sprints, auch bereits gestartete)
  - Mehrfachauswahl im Backlog: Checkboxen (inkl. „alle sichtbaren“) und Leiste „N selected · X pts → Plan into sprint…“ planen mehrere Tasks auf einmal ein oder nehmen sie aus dem Sprint (`POST /api/tasks/plan` mit `{ ids, sprint }`, alles oder nichts in einer Transaktion, max. 200 Tasks; geschlossene Sprints → 409)
  - In derselben Leiste setzen „Priority…“, „Assignee…“ (inkl. „— unassign —“) und „Epic…“ (inkl. „— no epic —“) das Feld für alle ausgewählten Tasks (`POST /api/tasks/bulk` mit `{ ids, set: { priority?, assignee?, epic? } }`, `null` leert; alles oder nichts, nur echte Änderungen landen im Verlauf, neue Assignees werden benachrichtigt; unbekanntes Epic → 400)
  - Epics löschen (nur Admin, `DELETE /api/epics/[id]`) geht, sobald kein aktiver Task mehr daran hängt (sonst `409`); archivierte Tasks verlieren dabei die Epic-Zuordnung.
  - Sprints löschen geht nur bei Status `planned` und mit Recht Admin oder `canDelete` (`DELETE /api/sprints/[id]`). Offene Tasks des Sprints kommen in den Backlog, erledigte behalten ihren Status. Aktive Sprints werden abgeschlossen, geschlossene bleiben wegen Bericht und Velocity erhalten.
- **Fälligkeiten & Kalender**
  - Farbige Fälligkeits-Badges auf Board-Karten, Backlog-Zeilen und im Dashboard: rot „3d overdue“, orange „today“, gelb „tomorrow“/„in 2d“ (bis 3 Tage), sonst das Datum; erledigte Tasks sind nie überfällig. Gerechnet wird im lokalen Kalendertag des Browsers. Filter „Due“ in Board und Backlog (überfällig, heute+überfällig, 7 Tage, ohne/mit Datum). Logik in `src/lib/due.ts`.
  - **Kalender** (`/calendar`, Taste `c`): Monatsraster (Mo–So) mit Tasks am Fälligkeitstag und Sprints als Band (aktiv/geplant/geschlossen), Monat per ‹ › / ←/→, „Today“ / `t`, `?month=YYYY-MM` in der URL; Filter Assignee und „Hide done“, Leiste mit überfälligen Tasks. Klick öffnet den Task-Dialog. Termine per **Drag & Drop** auf einen anderen Tag verschieben; Seitenleiste „No date“ (offene Tasks ohne Datum des aktiven bzw. gewählten Sprints) zum Hineinziehen, Ablegen dort entfernt das Datum. Logik in `src/lib/calendar.ts`.
  - **Erinnerungen:** Der Assignee bekommt eine Benachrichtigung, wenn ein offener Task heute fällig ist und noch einmal, wenn er überfällig wird (je Task und Fälligkeitsdatum einmal; neues Datum = neue Erinnerungen). Ohne Cron: Die Glocke schickt den lokalen Tag mit (`GET /api/notifications?count=unread&today=YYYY-MM-DD`, nur ±1 Tag zur Server-Zeit), der Server prüft höchstens alle 5 Minuten pro User. Abschaltbar unter Admin → Board („Due-Date Reminders“).
  - **iCal-Abo:** Im Kalender unter „Subscribe“ einen persönlichen Link erzeugen (`/api/calendar/<token>.ics`, optional `?mine=1` nur eigene Tasks) und in Google/Apple/Thunderbird/Outlook abonnieren. Tasks erscheinen als ganztägige Termine, Sprints als Zeitraum. Der Link funktioniert ohne Login (geheimes Token, 24 Zufallsbytes); „New link“ macht den alten sofort ungültig, „Turn off“ schaltet ab. Tokens liegen in der Tabelle `Setting` (keine Migration). API: `GET/POST/DELETE /api/calendar`. Logik in `src/lib/ical.ts`.
- **Archiv** (`/archive`): archivierte Tasks durchsuchen und wiederherstellen (Recht wie Archivieren: Admin oder `canDelete`). Tasks eines geschlossenen Sprints kommen dabei ohne Sprint in den Backlog.
- **Sprint-Auswertung** (siehe [unten](#sprint-auswertung)): Verlauf je Task, Sprint-Bericht beim Abschluss, Velocity und Planungshinweis
- Aufgaben mit Priorität, Assignee, Story Points, Fälligkeitsdatum, Tags und Markdown-Text
- **Checklisten** in Tasks: Markdown-Punkte (`- [ ]` / `- [x]`, auch `*`, `+`, `1.`) im Beschreibungstext, wie in Obsidian. Im Task-Dialog abhaken, hinzufügen, umbenennen (✎ oder Doppelklick) und entfernen, mit Fortschrittsbalken; Board-Karten und Backlog-Zeilen zeigen `☑ 2/5`. `POST /api/tasks/[id]/checklist` mit `{ op, index, text, … }`; hat jemand den Punkt inzwischen geändert (anderer User, Sync), kommt `409` und nichts wird geschrieben. Logik in `src/lib/checklist.ts`.
- **Abhängigkeiten** („blocked by“): Im Task-Dialog unter „Blocked by“ Blocker per Suche hinzufügen/entfernen, „Blocks“ zeigt die Gegenrichtung. Ein Task gilt als blockiert, solange mindestens ein Blocker weder `done` noch archiviert ist: `⛔ blocked` auf Board-Karten und Backlog-Zeilen, Rückfrage beim Ziehen nach „In Progress“ (keine Sperre). Wird der letzte offene Blocker erledigt (UI oder Sync), bekommt der Assignee des wartenden Tasks eine Benachrichtigung „unblocked“. Keine Selbstbezüge, keine Zyklen, höchstens 30 Blocker pro Task. API: `GET/POST/DELETE /api/tasks/[id]/dependencies` (`{ blocker }` bzw. `?blocker=<id>`). Logik in `src/lib/dependencies.ts`.
- **Kommentare** mit Benachrichtigungen an Assignee und Ersteller
  - **@Mentions**: `@username` benachrichtigt die erwähnte Person (nur existierende Usernamen, auch mit Leerzeichen; längster Treffer gewinnt, E-Mail-Adressen zählen nicht). Im Task-Dialog schlägt `@` passende Namen vor (↑/↓, Enter/Tab, Esc); Erwähnungen werden hervorgehoben. Logik in `src/lib/mentions.ts`.
- **Benachrichtigung bei Zuweisung** einer Aufgabe (außer bei Selbstzuweisung)
- **Command Palette** (`Ctrl/Cmd + K`)
- **Konto** (`/account`, Link „Account · @name“ in der Seitenleiste): Profil ansehen, **eigenes Passwort ändern** (`POST /api/account/password` mit `{ current, next }`; falsches aktuelles Passwort → 403, nach 5 Fehlversuchen in 15 min → 429) und **überall abmelden** (`DELETE /api/account/sessions`). Ein neues Passwort (selbst oder durch einen Admin gesetzt) beendet alle Sitzungen dieses Users; bei der eigenen Änderung meldet die Seite dich sofort mit dem neuen Passwort wieder an. Technisch: Spalte `User.sessionVersion`, JWTs mit älterer Version werden bei der nächsten Session-Prüfung verworfen (`src/lib/session-refresh.ts`). iCal-Links bleiben davon unberührt.
  - **Benachrichtigungen pro Art abschalten** (zugewiesen, Mentions, Kommentare, entblockt, Fälligkeits-Erinnerungen): abgeschaltete Benachrichtigungen entstehen gar nicht erst – gilt für UI, Mehrfachbearbeitung und Obsidian-Sync. `GET/PATCH /api/account/preferences` mit `{ mutedNotifications: [...] }`, Spalte `User.mutedNotifications`, Regel in `src/lib/notification-prefs.ts`. Der globale Schalter „Due-Date Reminders“ (Admin → Board) gilt weiterhin zusätzlich.
  - **Vorwarnung „due tomorrow“** (opt-in, `remindDueTomorrow` in denselben Preferences): Erinnerung schon am Vortag, zusätzlich zu „heute fällig“/„überfällig“.
  - **Kalender-Abo** (iCal-Link erzeugen, erneuern, abschalten) auch auf der Konto-Seite, nicht nur im Kalender unter „Subscribe“.
  - **Darstellung am Konto** (Abschnitt „Appearance“): **Theme** (Dark/Light/„Per device“) und **Startseite** (Dashboard/Board/Backlog/Kalender) gelten auf allen Geräten. Die Startseite greift nach dem Login (Weiterleitung über `/start`) und beim Öffnen der App unter `/` (Lesezeichen, Home-Bildschirm); der Link „Dashboard“ in der Seitenleiste zeigt weiter das Dashboard. Bei festem Theme ändert der Schalter in der Seitenleiste es für alle Geräte, bei „Per device“ bleibt er lokal (`localStorage`) wie bisher. `PATCH /api/account/preferences` mit `{ theme, startPage }` (`null` = Standard), Spalten `User.theme`/`User.startPage`, Regeln in `src/lib/user-prefs.ts`.
- **Passwort-Reset per Link:** Admin → „Reset PW“ → „Create reset link“ erzeugt einen einmaligen Link `/reset/<token>` (24 h gültig, ersetzt ältere Links des Users; `POST /api/users/[id]/reset-link`). Der User setzt darüber selbst ein neues Passwort (`POST /api/reset/<token>`, öffentlich), wird angemeldet und alle alten Sitzungen enden. Gespeichert wird nur der SHA-256 des Tokens (Tabelle `PasswordReset`). Das Passwort direkt setzen geht weiterhin.
- **Benutzerverwaltung**: erster User wird Admin (`/setup`, auch bei parallelen Anfragen genau einer), weitere per Einladungslink; Rollen `admin`/`member`, Zusatzrecht `canDelete`; Rechteänderungen und Löschungen wirken sofort (Rolle wird bei jeder Session-Prüfung aus der DB gelesen)
- **Obsidian-Sync** über `GET/POST /api/sync` (API-Key)

## Stack

Next.js 15 (App Router) · React 19 · NextAuth v5 (Credentials, JWT) · Prisma 5 · PostgreSQL · Tailwind CSS 3

## Lokal starten

Voraussetzungen: Node 20+ und eine PostgreSQL-Datenbank.

```bash
npm ci
# .env anlegen, siehe Tabelle unten
npm run db:migrate   # Migrationen anwenden
npm run dev          # http://localhost:3000 → /setup legt den ersten Admin an
```

### Umgebungsvariablen (`.env`)

| Variable        | Pflicht | Zweck |
|-----------------|---------|-------|
| `DATABASE_URL`  | ja      | PostgreSQL-Verbindung (z. B. mit Pooler) |
| `DIRECT_URL`    | ja      | Direkte DB-Verbindung für Migrationen |
| `AUTH_SECRET`   | ja      | Secret für NextAuth-JWTs (`openssl rand -base64 32`) |
| `SYNC_API_KEY`  | nein    | Aktiviert `/api/sync`; ohne Key antwortet der Endpoint immer mit 401 |

## Scripts

| Befehl              | Zweck |
|---------------------|-------|
| `npm run dev`       | Dev-Server (Turbopack) |
| `npm run build`     | `prisma generate` + Produktions-Build |
| `npm test`          | Unit-Tests (Vitest) |
| `npm run typecheck` | TypeScript-Prüfung |
| `npm run db:migrate`/`db:push`/`db:studio` | Prisma-Werkzeuge |

## Obsidian-Sync-API

Header: `x-api-key: <SYNC_API_KEY>`

- `GET /api/sync` → `{ tasks, sprints, epics }` (archivierte Tasks ausgenommen)
- `POST /api/sync` mit `{ tasks?, sprints?, epics? }` → Upsert per `id`. Tasks referenzieren Epics/Sprints über die Felder `epic` und `sprint` (IDs).
  - Alles-oder-nichts: Der Sync läuft in einer Transaktion. Ungültige Werte oder unbekannte Epic-/Sprint-IDs → `400` mit `{ error, errors: [...] }`, es wird nichts geschrieben.
  - Einträge ohne `id` oder `title` werden übersprungen und in `skipped` gezählt. Antwort: `{ ok, synced: { tasks, sprints, epics }, skipped }`.
  - Erlaubte Werte: siehe [Validierung](#validierung).
  - Setzt der Sync einen Sprint auf `closed`, wird danach ein Sprint-Bericht gespeichert. Anders als in der UI
    verschiebt/archiviert der Sync dabei keine Tasks – das bleibt Sache des Vaults.
  - Ein in der UI gelöschter Sprint wird beim nächsten Sync wieder angelegt, wenn er noch im Vault steht. Also auch dort entfernen.
  - **Abhängigkeiten:** `GET` liefert je Task `blockedBy: ["<task-id>", …]` (sortiert, auch archivierte Blocker, damit ein
    Hin-und-zurück nichts verliert). Im `POST` ersetzt `blockedBy` die Blocker dieses Tasks komplett; `null` oder `[]`
    entfernt alle. **Fehlt das Feld, bleiben die gespeicherten Blocker unverändert** (ältere Plugins kennen es nicht).
    Unbekannte Task-IDs, Selbstbezug, mehr als 30 Blocker oder ein Zyklus → `400`, nichts wird geschrieben. Blocker
    dürfen Tasks aus demselben Payload sein. Änderungen landen im Verlauf (Akteur `obsidian-sync`).
  - Setzt der Sync einen bestehenden Task auf `done`, bekommen die Assignees der dadurch freien Tasks eine
    „unblocked“-Benachrichtigung (wie in der UI).

## Sprint-Auswertung

Grundlage ist ein **Aktivitätsprotokoll** (`TaskEvent`): Jede Änderung eines Task-Felds wird mit Akteur und Zeitpunkt
gespeichert – aus der UI (eingeloggter User), beim Sprint-Abschluss und aus dem Obsidian-Sync (Akteur
`obsidian-sync`, nur echte Unterschiede). Beschreibungstexte werden nicht gespeichert, nur „geändert“.

| Ansicht | Wo | Datenbasis |
|---------|----|-----------|
| **Verlauf** eines Tasks | Task-Dialog → „History“ (`GET /api/tasks/[id]/activity`) | `TaskEvent` |
| **Burndown** | Dashboard (aktiver Sprint), Sprint-Bericht | Ereignisse rückwärts abgespielt (`src/lib/burndown.ts`); Sprints, die vor dem Protokoll begannen, sind als „approximate“ markiert |
| **Sprint-Bericht** | Sprints → „Report“ bei geschlossenen Sprints (`GET /api/sprints/[id]/report`) | Snapshot beim Schließen (`SprintReport`): zugesagt, erledigt, Scope-Änderung, übertragen, Burndown |
| **Velocity** + Planungshinweis | Sprints-Seite und Backlog mit Sprint-Filter (nur mit Story Points) | Ø erledigter Punkte der letzten 3 Berichte (`src/lib/velocity.ts`); „Planned X pts · Ø Y pts“ je geplantem/aktivem Sprint, orange ab > 120 % |

Berichte entstehen beim Schließen in der UI und – wenn der Vault einen Sprint auf `closed` setzt – nach dem Sync
(Akteur `obsidian-sync`; ein vorhandener Bericht wird nicht überschrieben). Sprints, die vor dieser Funktion
geschlossen wurden, haben keinen Bericht und zählen nicht zur Velocity.

## Validierung

Alle schreibenden Routen (Tasks, Sprints, Epics, Sync, Board-Settings) prüfen Payloads serverseitig (`src/lib/validation.ts`) und antworten bei Fehlern mit `400 { error, errors }`.

| Feld | Erlaubt |
|------|---------|
| Task `status` | `backlog`, `todo`, `in-progress`, `review`, `done` |
| Task `priority` | `low`, `medium`, `high`, `urgent` |
| Task `estimate` | ganze Zahl 0–1000 oder `null` |
| Task `due`, Sprint `startDate`/`endDate` | `YYYY-MM-DD` (Sprint-Daten auch `""`); Ende nicht vor Start |
| Sprint `status` | `planned`, `active`, `closed` |
| Epic `status` / `color` | `active`, `done` / Hex-Farbe `#rgb` oder `#rrggbb` |
| `title` | Pflicht, max. 300 Zeichen |
| Board-Settings `showStoryPoints`, `showComments` | `true`/`false`; andere Keys → 400 |

Unerwartete Fehler werden serverseitig geloggt; Clients bekommen nur `Internal server error` statt interner Meldungen.

## Projektstruktur

```
prisma/            Schema + Migrationen
src/app/           Seiten und API-Routen (App Router)
src/components/    Client-Komponenten der einzelnen Ansichten
src/lib/data.ts    Datenzugriff (Prisma) + Typen
src/lib/ids.ts     Reine ID-Helfer (getestet)
src/lib/tags.ts, archive.ts  Tag-Parsing/-Anzeige, Archiv-Suche und Wiederherstellen-Regel (rein, getestet)
src/lib/assignee-filter.ts   Assignee-Filter für Board/Backlog („Me“, „Unassigned“, Person; rein, getestet)
src/lib/validation.ts  Payload-Validierung (getestet)
src/lib/activity.ts    Aktivitätsprotokoll: Diff und Anzeige (getestet)
src/lib/burndown.ts, sprint-report.ts, velocity.ts  Sprint-Auswertung (rein, getestet)
src/lib/api*.ts    Einheitliche Fehlerantworten der API-Routen
src/lib/permissions.ts, sprint-delete.ts  Rechte- und Sprint-Lösch-Regeln (rein, getestet)
src/app/api/__tests__/  Verdrahtungstests der API-Routen (Session/Datenschicht gemockt, ohne DB)
src/auth*.ts       NextAuth-Konfiguration, src/middleware.ts schützt Routen
```

Weitere Pläne: [docs/ROADMAP.md](docs/ROADMAP.md)
