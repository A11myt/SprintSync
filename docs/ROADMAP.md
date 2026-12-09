# Roadmap (Vorschlag)

Stand: 2026-12-09. Priorität: **P1** = bald, **P2** = mittelfristig, **P3** = Idee.

## Qualität & Sicherheit

| Prio | Punkt | Warum |
|------|-------|-------|
| P1 | Test-DB + Integrationstests der API-Routen (Postgres in Docker, `pg-mem` oder `embedded-postgres` – Letzteres braucht ein npm-Postinstall-Skript, siehe TODO-Jason) | Verdrahtung (Session, Rechte, Validierung, Fehler-Mapping) aller API-Routen außer NextAuth ist mit gemockter Daten-/DB-Schicht getestet; die Prisma-Queries selbst (`data.ts`, Admin-Guard-Transaktion, Sync-Upserts) weiterhin nicht |
| P1 | CI (GitHub Actions): typecheck, test, build | Schutz vor Regressionen bei PRs |
| P3 | Login-Limit persistent/geteilt (DB oder Redis), falls mehrere Instanzen laufen | Aktuell In-Memory pro Prozess |
| P3 | Middleware (Edge) prüft nur die Signatur des JWT; Seiten/APIs prüfen die DB. Falls nötig: kurzer In-Memory-Cache für den User-Lookup, wenn die zusätzliche Query pro `auth()` messbar wird | Ein indizierter Lookup pro Request ist für kleine Teams unkritisch |
| P3 | Playwright-E2E für Login → Task anlegen → Sprint abschließen | Deckt die Kernflows ab |

## Features

| Prio | Punkt |
|------|-------|
| P3 | Archiv: Detailansicht/Verlauf archivierter Tasks, Paginierung (aktuell die neuesten 500), echtes `archivedAt` statt `updatedAt` |
| P3 | Obsidian-Sync: Verhalten bei Upsert eines archivierten Tasks klären/dokumentieren |
| P3 | Notifications: alte Zeilen ohne `kind` einmalig per Skript nachtragen, dann die Text-Ableitung entfernen; Aufbewahrung (gelesene nach X Tagen löschen) |
| P3 | Velocity nach Anzahl Tasks für Teams ohne Story Points |
| P3 | Backlog: Drag & Drop in einen Sprint; Mehrfachauswahl auch auf dem Board |
| P3 | „Me“-Filter auch im Command Palette (Schnellsprung „Meine Tasks“) und Assignee-Filter in der Archiv-Ansicht |
| P3 | Aufbewahrung des Aktivitätsprotokolls (aktuell unbegrenzt) |
| P3 | Epics löschen mit Recht `canDelete` statt nur Admin (wie Sprints/Archiv) – Produktentscheidung, siehe TODO-Jason |
| P3 | Obsidian-Plugin im selben Repo/Monorepo dokumentieren und versionieren; `blockedBy` im Frontmatter lesen/schreiben (API steht) |
| P3 | Abhängigkeiten: Filter „nur blockierte“ / „nur startbereite“ in Board und Backlog; Abhängigkeiten im Sprint-Bericht |
| P3 | Checklisten: Punkte per Drag & Drop umsortieren; Fortschritt optional in die Burndown-Berechnung einbeziehen |
| P3 | Kalender: Wochenansicht, Tasks mit Start- *und* Enddatum (Zeitraum statt Stichtag), Feiertage; Drag & Drop auch auf Touch-Geräten |
| P3 | Erinnerungen: Sammelmeldung statt je Task; Erinnerung auch bei Obsidian-Sync ohne Browser (Cron/Job) |
| P3 | iCal-Feed: Token-Lookup in eigener Tabelle statt `Setting`; Feed pro Sprint/Epic; Feed-Zugriffe protokollieren |

## Erledigt

- 2026-12-09: Konto-Seite `/account`: eigenes Passwort ändern (aktuelles Passwort nötig, 5 Fehlversuche/15 min), „Sign out everywhere“; Passwortwechsel (auch durch Admin) beendet alle Sitzungen (`User.sessionVersion` im JWT, Migration); Benachrichtigungen pro User und Art abschaltbar (`User.mutedNotifications`), Vorwarnung „due tomorrow“ (opt-in), Kalender-Abo auf der Konto-Seite; Passwort-Reset per Einmal-Link (Tabelle `PasswordReset`, nur Token-Hash); Theme und Startseite am Konto (`User.theme`, `User.startPage`); eine Migration `20261209000000_add_account_settings`
- 2026-12-08: Fälligkeiten & Kalender: farbige Due-Badges und Due-Filter (Board/Backlog, Dashboard rechnet lokal statt UTC), Kalender `/calendar` mit Sprint-Bändern und Drag & Drop für Fälligkeiten, Erinnerungen „due today“/„overdue“ (Notification-Art `due`, ohne Cron, abschaltbar), persönlicher iCal-Feed mit Token

- 2026-12-07: Task-Struktur: Checklisten im Beschreibungstext (abhaken/hinzufügen/umbenennen/entfernen, `☑ 2/5`), Abhängigkeiten „blocked by“ (Modell `TaskDependency`, keine Zyklen, `⛔ blocked`, Rückfrage beim Start, Benachrichtigung „unblocked“), `blockedBy` im Obsidian-Sync (beide Richtungen, fehlendes Feld = unverändert)
- 2026-12-07: Assignee-Filter in Board und Backlog („Me“ = angemeldeter User, „Unassigned“, jede Person inkl. ehemaliger Assignees; Klick auf `@name` filtert/hebt auf; reine Logik in `src/lib/assignee-filter.ts`)
- 2026-12-06: Notifications: eigene Spalte `kind` (assigned/mention/comment, alte Zeilen weiter per Text abgeleitet), „Load older“ (`GET /api/notifications?before=<id>`), Filter „Unread only“; die Glocke zählt jetzt *alle* ungelesenen (`?count=unread`) statt nur die unter den neuesten 30
- 2026-12-06: Notifications-Seite: Klick öffnet den Task-Dialog direkt dort und markiert nur diesen Eintrag gelesen (`POST /api/notifications` mit `{ ids }`, ohne Body weiter „alle“), Art „mentioned you“/„assigned you“/„commented“ ohne Migration abgeleitet (`notificationKind`), @Mentions hervorgehoben, Glocke aktualisiert sofort; Mention-Farbe im Task-Dialog war unsichtbar (`text-accent` ist eine Hintergrundfarbe) → `text-primary`; Task-Dialog zeigt bei archiviertem/gelöschtem Task eine Meldung statt leer zu bleiben
- 2026-12-06: Archiv-Mehrfachauswahl: mehrere archivierte Tasks auf einmal wiederherstellen (`POST /api/tasks/restore`, Admin/`canDelete`, alles oder nichts, gleiche Platzierungsregel wie einzeln)
- 2026-12-06: Backlog-Mehrfachauswahl: Tags hinzufügen/entfernen (`addTags`/`removeTags` in `POST /api/tasks/bulk`, Regel `editTagList` in `src/lib/bulk-edit.ts`) und mehrere Tasks archivieren (`POST /api/tasks/archive`, Admin/`canDelete`, alles oder nichts)
- 2026-12-06: Backlog-Mehrfachauswahl auch für Priorität, Assignee und Epic (`POST /api/tasks/bulk`, eine Transaktion, Regeln in `src/lib/bulk-edit.ts`)
- 2026-12-06: Backlog-Mehrfachauswahl: mehrere Tasks auf einmal in einen Sprint einplanen/herausnehmen (`POST /api/tasks/plan`, eine Transaktion, Regeln in `src/lib/bulk-plan.ts`)
- 2026-12-05: Sprint-Planung im Backlog (Sprint-Spalte mit Schnellzuweisung, Sprint-Filter, Velocity-Planungshinweis; reine Logik in `src/lib/backlog-plan.ts`); `/api/setup` legt auch bei parallelen Requests nur einen Admin an (serialisierbare Transaktion)
- 2026-12-05: Board-Settings validiert (nur bekannte Boolean-Schalter, sonst 400); Epic löschen klappt trotz archivierter Tasks (vorher FK-Fehler); Verdrahtungstests für Epic-, User-, Invite-, Setup-, Settings- und Sync-Routen (`admin-routes.test.ts`)
- 2026-12-05: @Mentions in Kommentaren (Benachrichtigung, Hervorhebung, Autocomplete im Task-Dialog); Kommentar auf fehlenden/archivierten Task → 404; Verdrahtungstests für Kommentar- und Notification-Routen
- 2026-12-05: Geplante Sprints löschen (Tasks zurück ins Backlog), Rechteprüfung `canDelete` zentral in `src/lib/permissions.ts`
- 2026-12-05: Verdrahtungstests für Task-, Archiv- und Sprint-Routen ohne DB (gemockte Session/Datenschicht)
- 2026-12-05: Archiv-Ansicht `/archive` mit Suche und Wiederherstellen (`POST /api/tasks/[id]/restore`, Regel in `src/lib/archive.ts`)
- 2026-12-05: Tags beim Anlegen setzen; Tag-Chips auf Board-Karten und Backlog-Zeilen (Klick filtert); neuer Task auf dem Board landet im gewählten Sprint
- 2026-12-04: Sprint-Auswertung: Aktivitätsprotokoll (`TaskEvent`), Verlauf im Task-Dialog, Burndown im Dashboard, Sprint-Bericht beim Abschluss (auch per Sync), Velocity + Planungshinweis

- 2026-12-04: Rolle/Rechte werden bei jeder Session-Prüfung aus der DB nachgeladen; gelöschte User sind sofort abgemeldet
- 2026-12-04: Tag-Filter in Board/Backlog, Tags im Task-Dialog bearbeitbar (`src/lib/tags.ts`)
- 2026-12-04: Letzter Admin kann nicht degradiert/gelöscht werden (409)
- 2026-12-04: Login-Rate-Limit (10 Fehlversuche pro Username / 15 min, In-Memory)
- 2026-12-04: Einheitliche Username-/Passwortregeln (6–256 Zeichen) für Setup, Einladung, Admin (`src/lib/credentials.ts`)
- 2026-12-04: Serverseitige Validierung für Task-/Sprint-/Epic-/Sync-Payloads (`src/lib/validation.ts`)
- 2026-12-04: `/api/sync` in Transaktion, unbekannte Epic-/Sprint-IDs → 400 statt 500
- 2026-12-04: Einheitliche Fehlerbehandlung (Prisma-Codes statt String-Vergleich, keine internen Fehlertexte an Clients)
- 2026-12-04: Benachrichtigung bei Zuweisung einer Aufgabe
