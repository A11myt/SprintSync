# SprintSync

Schlankes, selbst gehostetes Sprint-Board für kleine Teams – mit Zwei-Wege-Sync zu einem Obsidian-Vault.

## Features

- **Dashboard** mit aktivem Sprint, Fortschritt und eigenen Aufgaben
- **Board** (Kanban: backlog → todo → in-progress → review → done)
- **Backlog**, **Sprints** (planen, aktivieren, abschließen) und **Epics**
- Aufgaben mit Priorität, Assignee, Story Points, Fälligkeitsdatum, Tags und Markdown-Text
- **Kommentare** mit Benachrichtigungen an Assignee und Ersteller
- **Command Palette** (`Ctrl/Cmd + K`)
- **Benutzerverwaltung**: erster User wird Admin (`/setup`), weitere per Einladungslink; Rollen `admin`/`member`, Zusatzrecht `canDelete`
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

## Projektstruktur

```
prisma/            Schema + Migrationen
src/app/           Seiten und API-Routen (App Router)
src/components/    Client-Komponenten der einzelnen Ansichten
src/lib/data.ts    Datenzugriff (Prisma) + Typen
src/lib/ids.ts     Reine ID-Helfer (getestet)
src/auth*.ts       NextAuth-Konfiguration, src/middleware.ts schützt Routen
```

Weitere Pläne: [docs/ROADMAP.md](docs/ROADMAP.md)
