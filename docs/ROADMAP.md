# Roadmap (Vorschlag)

Stand: 2026-12-04. Priorität: **P1** = bald, **P2** = mittelfristig, **P3** = Idee.

## Qualität & Sicherheit

| Prio | Punkt | Warum |
|------|-------|-------|
| P1 | Serverseitige Validierung für `status`, `priority`, `estimate`, `due` in Task-/Sprint-/Sync-Routen (z. B. zod) | Aktuell landen beliebige Strings in der DB; das Board kennt nur feste Spalten |
| P1 | `/api/sync`: Upserts in Transaktion, unbekannte Epic-/Sprint-IDs abfangen statt 500 | Ein fehlerhafter Datensatz bricht den Sync mitten drin ab |
| P1 | Test-DB + Integrationstests der API-Routen (Postgres in Docker oder `pg-mem`) | Routen sind bislang nur per Typecheck/Build geprüft |
| P1 | CI (GitHub Actions): typecheck, test, build | Schutz vor Regressionen bei PRs |
| P2 | Letzten Admin nicht degradieren/löschen lassen | Sonst sperrt man sich aus der Admin-Ansicht aus |
| P2 | Login-Rate-Limit | Schutz gegen Passwort-Raten |
| P2 | Einheitliche Fehlerbehandlung (`isNotFound` statt String-Vergleich von Prisma-Meldungen, keine internen Fehlertexte an Clients) | Robustheit, weniger Informationsleck |
| P2 | Mindestlänge für Passwort auch bei Setup/Einladung (wie bei Admin-Änderung: 6+) | Konsistenz |
| P3 | Playwright-E2E für Login → Task anlegen → Sprint abschließen | Deckt die Kernflows ab |

## Features

| Prio | Punkt |
|------|-------|
| P1 | Benachrichtigung bei Zuweisung einer Aufgabe (nicht nur bei Kommentaren) |
| P2 | Sprint-Burndown im Dashboard (Story Points über Zeit) |
| P2 | Archiv-Ansicht: archivierte/erledigte Tasks wiederherstellen |
| P2 | Filter nach Tags im Board/Backlog |
| P3 | @Mentions in Kommentaren |
| P3 | Löschen von Sprints (Tasks zurück ins Backlog) |
| P3 | Obsidian-Plugin im selben Repo/Monorepo dokumentieren und versionieren |
